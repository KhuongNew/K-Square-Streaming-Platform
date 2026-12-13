"""Authenticated, bounded Session API server for Kaggle/Colab notebooks."""
from __future__ import annotations

import hashlib
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import queue
import re
import shutil
import threading
from typing import Any, Callable
import uuid

try:
    from ai_lyric_system.remote_session.contract import (
        CHUNK_BYTES,
        MAX_AUDIO_BYTES,
        PROTOCOL_VERSION,
        bytes_sha256,
        file_sha256,
        validate_job_id,
        validate_session_key,
        validate_whisper_model,
    )
    from ai_lyric_system.remote_session.notebook_runner import (
        detect_gpu_info,
        loaded_model_names,
        run_notebook_transcription,
    )
except ImportError:  # Embedded flat layout inside Kaggle/Colab notebook runtime
    from contract import (  # type: ignore[no-redef]
        CHUNK_BYTES,
        MAX_AUDIO_BYTES,
        PROTOCOL_VERSION,
        bytes_sha256,
        file_sha256,
        validate_job_id,
        validate_session_key,
        validate_whisper_model,
    )
    from notebook_runner import (  # type: ignore[no-redef]
        detect_gpu_info,
        loaded_model_names,
        run_notebook_transcription,
    )


RUNTIME_VERSION = "ksquare-session-v1"


def _atomic_write_json(path: Path, value: Any) -> None:
    tmp = path.with_name(f"{path.name}.{uuid.uuid4().hex}.tmp")
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    with tmp.open("x", encoding="utf-8") as stream:
        stream.write(text)
        stream.flush()
        os.fsync(stream.fileno())
    tmp.replace(path)


class RemoteSessionService:
    """Single-GPU-queue job manager for a live Kaggle/Colab notebook session."""

    def __init__(
        self,
        root: Path | str,
        session_key: str,
        *,
        runner: Callable[[Path, dict[str, Any], Callable[[int, str], None]], dict[str, Any]] | None = None,
        platform: str = "notebook",
        max_pending: int = 4,
    ) -> None:
        self.key = validate_session_key(session_key)
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self.runner = runner or run_notebook_transcription
        self.platform = str(platform or "notebook")
        self.max_pending = max(1, min(8, int(max_pending)))
        self._lock = threading.RLock()
        self._stop = threading.Event()
        self._pending: queue.Queue[str | None] = queue.Queue(maxsize=self.max_pending)

        identity_path = self.root / "session.json"
        if identity_path.exists():
            info = json.loads(identity_path.read_text(encoding="utf-8"))
            self.session_id = str(info["session_id"])
        else:
            self.session_id = uuid.uuid4().hex
            _atomic_write_json(
                identity_path,
                {"session_id": self.session_id, "runtime_version": RUNTIME_VERSION},
            )

        self._jobs: dict[str, tuple[dict[str, Any], dict[str, Any]]] = {}
        for folder in self.root.iterdir():
            if not folder.is_dir():
                continue
            if folder.is_symlink():
                continue
            req_path = folder / "request.json"
            state_path = folder / "state.json"
            if not (req_path.is_file() and state_path.is_file()):
                continue
            req = json.loads(req_path.read_text(encoding="utf-8"))
            state = json.loads(state_path.read_text(encoding="utf-8"))
            if state.get("status") in {"queued", "running"}:
                state["status"] = "error"
                state["error_code"] = "SESSION_INTERRUPTED"
                state["error"] = "Notebook session restarted while job was running"
                _atomic_write_json(state_path, state)
            self._jobs[folder.name] = (req, state)

        self._worker = threading.Thread(
            target=self._work_loop,
            daemon=True,
            name="ksquare-session-worker",
        )
        self._worker.start()

    def _job_dir(self, job_id: str) -> Path:
        safe_id = validate_job_id(job_id)
        folder = (self.root / safe_id).resolve()
        folder.relative_to(self.root)
        if folder.is_symlink():
            raise ValueError("Unsafe job directory")
        return folder

    def health(self) -> dict[str, Any]:
        gpu = detect_gpu_info()
        return {
            "protocol": PROTOCOL_VERSION,
            "session_id": self.session_id,
            "runtime_version": RUNTIME_VERSION,
            "platform": self.platform,
            "chunk_bytes": CHUNK_BYTES,
            "max_audio_bytes": MAX_AUDIO_BYTES,
            "max_pending": self.max_pending,
            "device": gpu["device"],
            "gpu_name": gpu["gpu_name"],
            "models_loaded": loaded_model_names(),
        }

    def create_job(self, body: dict[str, Any]) -> dict[str, Any]:
        job_id = validate_job_id(str(body.get("job_id") or ""))
        audio_sha256 = str(body.get("audio_sha256") or "").strip().lower()
        if not re.fullmatch(r"[0-9a-f]{64}", audio_sha256):
            raise ValueError("audio_sha256 must be a 64-char hex digest")
        audio_bytes = int(body.get("audio_bytes") or 0)
        if not 1 <= audio_bytes <= MAX_AUDIO_BYTES:
            raise ValueError("audio_bytes must be between 1 and 100 MiB")
        whisper_model = validate_whisper_model(str(body.get("whisper_model") or "medium"))
        whisper_profile = str(body.get("whisper_profile") or "lyrics_vad_off")
        enable_demucs = bool(body.get("enable_demucs", False))
        language = str(body["language"]).strip() if body.get("language") else None
        filename = Path(str(body.get("filename") or "audio.bin")).name[:120] or "audio.bin"

        spec = {
            "job_id": job_id,
            "audio_sha256": audio_sha256,
            "audio_bytes": audio_bytes,
            "filename": filename,
            "whisper_model": whisper_model,
            "whisper_profile": whisper_profile,
            "enable_demucs": enable_demucs,
            "language": language,
        }

        with self._lock:
            existing = self._jobs.get(job_id)
            if existing is not None:
                if existing[0] != spec:
                    raise ValueError("Job identity already exists with different parameters")
                return self.status(job_id)

            active = [
                (req, st)
                for req, st in self._jobs.values()
                if st.get("status") not in {"complete", "error"}
            ]
            if len(active) >= self.max_pending:
                raise ValueError("Session queue is full")
            free_bytes = shutil.disk_usage(self.root).free
            if audio_bytes + 64 * 1024 * 1024 > free_bytes:
                raise ValueError("Insufficient notebook disk space")

            folder = self._job_dir(job_id)
            folder.mkdir(parents=True, exist_ok=False)
            state = {
                "status": "receiving",
                "progress": 0,
                "stage": "receiving",
                "error": "",
                "error_code": "",
            }
            _atomic_write_json(folder / "request.json", spec)
            _atomic_write_json(folder / "state.json", state)
            self._jobs[job_id] = (spec, state)
            return self.status(job_id)

    def upload_chunk(
        self,
        job_id: str,
        offset: int,
        data: bytes,
        expected_sha256: str,
    ) -> dict[str, Any]:
        if not data or len(data) > CHUNK_BYTES or bytes_sha256(data) != expected_sha256.lower():
            raise ValueError("Chunk size or SHA-256 mismatch")

        with self._lock:
            spec, state = self._jobs[job_id]
            if state["status"] != "receiving":
                raise ValueError("Job is not receiving input")
            if offset < 0 or offset + len(data) > spec["audio_bytes"]:
                raise ValueError("Upload chunk exceeds declared audio_bytes")

            audio_file = self._job_dir(job_id) / "input.audio"
            current_size = audio_file.stat().st_size if audio_file.exists() else 0
            if offset < current_size:
                with audio_file.open("rb") as stream:
                    stream.seek(offset)
                    if stream.read(len(data)) != data:
                        raise ValueError("Chunk replay content mismatch")
            elif offset == current_size:
                with audio_file.open("ab") as stream:
                    stream.write(data)
                    stream.flush()
                    os.fsync(stream.fileno())
            else:
                raise ValueError("Upload offset mismatch")
            return self.status(job_id)

    def submit_job(self, job_id: str, audio_sha256: str) -> dict[str, Any]:
        with self._lock:
            spec, state = self._jobs[job_id]
            if audio_sha256.strip().lower() != spec["audio_sha256"]:
                raise ValueError("Submitted audio_sha256 does not match job spec")
            if state["status"] == "receiving":
                audio_file = self._job_dir(job_id) / "input.audio"
                if (
                    not audio_file.is_file()
                    or audio_file.stat().st_size != spec["audio_bytes"]
                    or file_sha256(audio_file) != spec["audio_sha256"]
                ):
                    raise ValueError("Uploaded audio is incomplete or failed SHA-256 verification")
                state["status"] = "queued"
                state["stage"] = "queued"
                state["progress"] = 5
                _atomic_write_json(self._job_dir(job_id) / "state.json", state)
                self._pending.put(job_id)
            return self.status(job_id)

    def status(self, job_id: str) -> dict[str, Any]:
        with self._lock:
            spec, state = self._jobs[job_id]
            audio_file = self._job_dir(job_id) / "input.audio"
            received_bytes = audio_file.stat().st_size if audio_file.exists() else 0
            return {
                "session_id": self.session_id,
                "job_id": job_id,
                "status": state["status"],
                "progress": state.get("progress", 0),
                "stage": state.get("stage", ""),
                "received_bytes": received_bytes,
                "error": state.get("error", ""),
                "error_code": state.get("error_code", ""),
            }

    def read_result_bytes(self, job_id: str) -> tuple[bytes, str]:
        with self._lock:
            _, state = self._jobs[job_id]
            if state["status"] != "complete":
                raise ValueError("Job result is not ready")
            result_path = self._job_dir(job_id) / "result.json"
            if not result_path.is_file():
                raise FileNotFoundError("Result file missing")
            raw = result_path.read_bytes()
            return raw, bytes_sha256(raw)

    def _update_state(self, job_id: str, **updates: Any) -> None:
        with self._lock:
            _, state = self._jobs[job_id]
            state.update(updates)
            _atomic_write_json(self._job_dir(job_id) / "state.json", state)

    def _work_loop(self) -> None:
        while not self._stop.is_set():
            job_id = self._pending.get()
            if job_id is None:
                return
            try:
                with self._lock:
                    spec, state = self._jobs[job_id]
                    if state["status"] != "queued":
                        continue
                self._update_state(job_id, status="running", stage="started", progress=10)
                audio_path = self._job_dir(job_id) / "input.audio"

                def _on_progress(pct: int, stage: str) -> None:
                    self._update_state(job_id, progress=int(pct), stage=stage)

                result = self.runner(audio_path, dict(spec), _on_progress)
                _atomic_write_json(self._job_dir(job_id) / "result.json", result)
                self._update_state(job_id, status="complete", stage="complete", progress=100)
            except Exception as exc:
                self._update_state(
                    job_id,
                    status="error",
                    stage="error",
                    progress=100,
                    error=str(exc)[:500] or "Remote transcription failed",
                    error_code="REMOTE_TRANSCRIPTION_FAILED",
                )
            finally:
                try:
                    input_audio = self._job_dir(job_id) / "input.audio"
                    input_audio.unlink(missing_ok=True)
                except Exception:
                    pass
                self._pending.task_done()

    def close(self) -> None:
        self._stop.set()
        try:
            self._pending.put_nowait(None)
        except queue.Full:
            pass
        self._worker.join(timeout=2)


class RemoteSessionServer(ThreadingHTTPServer):
    allow_reuse_address = True

    def __init__(
        self,
        service: RemoteSessionService,
        *,
        host: str = "127.0.0.1",
        port: int = 0,
    ) -> None:
        self.service = service
        super().__init__((host, port), _RequestHandler)


class _RequestHandler(BaseHTTPRequestHandler):
    server: RemoteSessionServer

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return

    def _authorized(self) -> bool:
        header = self.headers.get("Authorization") or ""
        if not header.startswith("Bearer "):
            return False
        token = header[7:].strip()
        return hmac.compare_digest(token.encode("utf-8"), self.server.service.key.encode("utf-8"))

    def _send_json(self, status_code: int, payload: Any, *, extra_headers: dict[str, str] | None = None) -> None:
        raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(raw)

    def _read_body(self, limit: int) -> bytes:
        length_raw = self.headers.get("Content-Length")
        if length_raw is None:
            raise ValueError("Content-Length header is required")
        length = int(length_raw)
        if length < 0 or length > limit:
            raise ValueError("Request body exceeded limit")
        data = self.rfile.read(length)
        if len(data) != length:
            raise ValueError("Incomplete request body")
        return data

    def do_GET(self) -> None:  # noqa: N802
        if not self._authorized():
            self._send_json(401, {"error": "Unauthorized"})
            return
        try:
            if self.path == "/v1/health":
                self._send_json(200, self.server.service.health())
                return
            match_status = re.fullmatch(r"/v1/jobs/([A-Za-z0-9_-]{8,64})", self.path)
            if match_status:
                self._send_json(200, self.server.service.status(match_status.group(1)))
                return
            match_result = re.fullmatch(r"/v1/jobs/([A-Za-z0-9_-]{8,64})/result", self.path)
            if match_result:
                raw, sha = self.server.service.read_result_bytes(match_result.group(1))
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(raw)))
                self.send_header("X-Result-SHA256", sha)
                self.end_headers()
                self.wfile.write(raw)
                return
            self._send_json(404, {"error": "Not found"})
        except KeyError:
            self._send_json(404, {"error": "Job not found"})
        except ValueError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})

    def do_POST(self) -> None:  # noqa: N802
        if not self._authorized():
            self._send_json(401, {"error": "Unauthorized"})
            return
        try:
            body = json.loads(self._read_body(65536).decode("utf-8"))
            if not isinstance(body, dict):
                raise ValueError("JSON body must be an object")
            if self.path == "/v1/jobs":
                self._send_json(200, self.server.service.create_job(body))
                return
            match_submit = re.fullmatch(r"/v1/jobs/([A-Za-z0-9_-]{8,64})/submit", self.path)
            if match_submit:
                self._send_json(
                    200,
                    self.server.service.submit_job(
                        match_submit.group(1),
                        str(body.get("audio_sha256") or ""),
                    ),
                )
                return
            self._send_json(404, {"error": "Not found"})
        except KeyError:
            self._send_json(404, {"error": "Job not found"})
        except ValueError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})

    def do_PUT(self) -> None:  # noqa: N802
        if not self._authorized():
            self._send_json(401, {"error": "Unauthorized"})
            return
        try:
            match_upload = re.fullmatch(
                r"/v1/jobs/([A-Za-z0-9_-]{8,64})/input/([0-9]+)",
                self.path,
            )
            if not match_upload:
                self._send_json(404, {"error": "Not found"})
                return
            job_id = match_upload.group(1)
            offset = int(match_upload.group(2))
            data = self._read_body(CHUNK_BYTES)
            expected_sha = str(self.headers.get("X-Chunk-SHA256") or "")
            self._send_json(
                200,
                self.server.service.upload_chunk(job_id, offset, data, expected_sha),
            )
        except KeyError:
            self._send_json(404, {"error": "Job not found"})
        except ValueError as exc:
            self._send_json(400, {"error": str(exc)})
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})
