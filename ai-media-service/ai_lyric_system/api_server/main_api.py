from __future__ import annotations

import asyncio
import json
import logging
import os
import shutil
from pathlib import Path
from typing import Any
from uuid import uuid4

from celery.result import AsyncResult
from fastapi import (
    Depends,
    FastAPI,
    File,
    Form,
    HTTPException,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import redis.asyncio as aioredis

from ai_lyric_system.ai_worker.celery_app import celery_app
from ai_lyric_system.ai_worker.tasks import process_audio_task
from ai_lyric_system.api_server.schemas import TaskResponse, TranscribeConfig
from ai_lyric_system.core.paths import resolve_service_path
from ai_lyric_system.database.hasher import generate_audio_hash, generate_config_hash
from ai_lyric_system.database.local_cache import get_cached_lyrics
from ai_lyric_system.hardware.device_manager import (
    build_runtime_config,
    recommend_model,
    resolve_model_name,
)


logger = logging.getLogger(__name__)
app = FastAPI(title="AI Lyric System API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

INPUT_DIR = resolve_service_path("input")
INPUT_DIR.mkdir(parents=True, exist_ok=True)


@app.get("/api/ai-media/health")
async def health_check() -> dict[str, str]:
    return {
        "status": "ok",
        "service": "ai-media-service",
    }


def get_transcribe_config(
    model: str = Form(default="medium"),
    task: str = Form(default="transcribe"),
    word_timestamps: bool = Form(default=False),
    vad: bool = Form(default=False),
) -> TranscribeConfig:
    return TranscribeConfig(
        model=model,
        task=task,
        word_timestamps=word_timestamps,
        vad=vad,
    )


def _normalize_config(config: TranscribeConfig) -> dict[str, Any]:
    runtime = build_runtime_config("auto")
    requested_model = config.model or "medium"
    if requested_model == "auto":
        requested_model = recommend_model(runtime)

    return {
        "model": resolve_model_name(requested_model, runtime, False),
        "task": config.task,
        "language": None,
        "word_timestamps": config.word_timestamps,
        "vad": config.vad,
        "beam_size": 5,
    }


@app.post(
    "/api/transcribe",
    responses={
        200: {"description": "Cache hit"},
        202: {"model": TaskResponse, "description": "Task queued"},
    },
)
async def transcribe_audio(
    file: UploadFile = File(...),
    config: TranscribeConfig = Depends(get_transcribe_config),
) -> dict[str, Any]:
    safe_filename = Path(file.filename or "upload.bin").name
    temp_file_path = INPUT_DIR / f"{uuid4().hex}_{safe_filename}"

    try:
        with temp_file_path.open("wb") as output_file:
            shutil.copyfileobj(file.file, output_file)

        normalized_config = _normalize_config(config)
        audio_hash = generate_audio_hash(temp_file_path)
        config_hash = generate_config_hash(normalized_config)
        cache_key = f"{audio_hash}_{config_hash}"

        cached_payload = get_cached_lyrics(cache_key)
        if cached_payload is not None:
            if os.path.exists(temp_file_path):
                os.remove(temp_file_path)
            return {
                "status": "SUCCESS",
                "message": "Cache hit",
                "data": cached_payload,
            }

        task = process_audio_task.delay(str(temp_file_path), normalized_config)
        return JSONResponse(
            status_code=status.HTTP_202_ACCEPTED,
            content={
                "task_id": task.id,
                "status": "PENDING",
                "message": "Task da duoc dua vao hang doi.",
            },
        )
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Khong the tao task transcribe")
        try:
            if os.path.exists(temp_file_path):
                os.remove(temp_file_path)
        except Exception:
            logger.warning("Khong the don file tam sau khi transcribe endpoint loi.", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Khong the xu ly upload: {exc}",
        ) from exc
    finally:
        await file.close()


@app.get("/api/status/{task_id}")
async def get_task_status(task_id: str) -> dict[str, Any]:
    try:
        task_result = AsyncResult(task_id, app=celery_app)
        response: dict[str, Any] = {
            "task_id": task_id,
            "status": task_result.status,
        }

        if task_result.successful():
            response["data"] = task_result.result
        elif task_result.failed():
            response["error"] = str(task_result.info)
        elif task_result.info is not None and isinstance(task_result.info, dict):
            response["meta"] = task_result.info

        return response
    except Exception as exc:
        logger.exception("Khong the lay trang thai task %s", task_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Khong the truy van task status: {exc}",
        ) from exc


@app.websocket("/api/ws/stream/{task_id}")
@app.websocket("/api/stream/{task_id}")
async def stream_transcript(task_id: str, websocket: WebSocket) -> None:
    channel_name = f"stream:{task_id}"
    redis_client: aioredis.Redis | None = None
    pubsub = None
    should_close_websocket = False

    try:
        await websocket.accept()

        redis_client = aioredis.Redis(
            host=os.getenv("REDIS_HOST", "localhost"),
            port=int(os.getenv("REDIS_PORT", "6379")),
            db=int(os.getenv("REDIS_DB", "0")),
            decode_responses=True,
        )
        pubsub = redis_client.pubsub()
        await pubsub.subscribe(channel_name)

        async for message in pubsub.listen():
            if message.get("type") != "message":
                continue

            data = message["data"]

            try:
                await websocket.send_text(data)
            except WebSocketDisconnect:
                break
            except Exception:
                break

            try:
                payload = json.loads(data)
            except json.JSONDecodeError:
                payload = None

            if (
                payload
                and payload.get("type") == "status"
                and payload.get("status") in ["COMPLETED", "FAILED"]
            ):
                should_close_websocket = True
                break
    except WebSocketDisconnect:
        logger.info("WebSocket stream ngat ket noi cho task %s", task_id)
    except Exception as exc:
        logger.exception("WebSocket stream loi cho task %s", task_id)
        try:
            await websocket.close()
        except Exception:
            logger.debug("Bo qua loi dong websocket cho task %s: %s", task_id, exc, exc_info=True)
    finally:
        if should_close_websocket:
            try:
                await websocket.close()
            except Exception:
                logger.debug("Bo qua loi dong websocket cho task %s", task_id, exc_info=True)

        if pubsub is not None:
            try:
                await pubsub.unsubscribe(channel_name)
            except Exception:
                logger.debug("Bo qua loi unsubscribe Redis Pub/Sub cho task %s", task_id, exc_info=True)
            try:
                if hasattr(pubsub, "aclose"):
                    await pubsub.aclose()
                else:
                    await pubsub.close()
            except Exception:
                logger.debug("Bo qua loi dong Redis Pub/Sub cho task %s", task_id, exc_info=True)

        if redis_client is not None:
            try:
                if hasattr(redis_client, "aclose"):
                    await redis_client.aclose()
                else:
                    await redis_client.close()
            except Exception:
                logger.debug("Bo qua loi dong Redis client cho task %s", task_id, exc_info=True)
