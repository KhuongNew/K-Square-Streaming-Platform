from __future__ import annotations

import json
from pathlib import Path
import re
import time
from typing import Any, Callable
import urllib.error
import urllib.request

from ai_lyric_system.ai_worker.errors import AIJobError, TransientAIJobError
from ai_lyric_system.remote_session.contract import (
    CHUNK_BYTES,
    MAX_AUDIO_BYTES,
    MAX_RESULT_BYTES,
    PROTOCOL_VERSION,
    bytes_sha256,
    file_sha256,
    validate_job_id,
    validate_session_key,
    validate_session_url,
)


class RemoteSessionError(AIJobError):
    """Non-retryable remote session protocol/auth/input failure."""


class RemoteSessionConnectionError(TransientAIJobError):
    """Retryable transport/timeout failure when talking to Kaggle/Colab session."""


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[override]
        return None


class RemoteSessionClient:
    """Bounded HTTP client speaking K-Square Session API v1 over Cloudflare Quick Tunnel."""

    def __init__(
        self,
        session_url: str,
        session_key: str,
        *,
        allow_loopback: bool = False,
        timeout: float = 60.0,
    ) -> None:
        try:
            self.base_url = validate_session_url(session_url, allow_loopback=allow_loopback)
            self._key = validate_session_key(session_key)
        except ValueError as exc:
            raise RemoteSessionError("REMOTE_SESSION_INVALID_CONFIG", str(exc)) from exc
        self.timeout = max(5.0, float(timeout))
        # Disable system proxies and HTTP redirects so the Bearer token can never leave the tunnel.
        self._opener = urllib.request.build_opener(
            urllib.request.ProxyHandler({}),
            _NoRedirectHandler(),
        )

    def _request(
        self,
        method: str,
        path: str,
        *,
        json_body: dict[str, Any] | None = None,
        binary_body: bytes | None = None,
        extra_headers: dict[str, str] | None = None,
        max_response_bytes: int = 256 * 1024,
    ) -> tuple[bytes, Any]:
        if not re.fullmatch(r"/v1/[A-Za-z0-9_./-]+", path):
            raise RemoteSessionError("REMOTE_SESSION_REJECTED", "Invalid remote API path")

        data: bytes | None = None
        headers: dict[str, str] = {"Authorization": f"Bearer {self._key}"}
        if binary_body is not None:
            data = binary_body
            headers["Content-Type"] = "application/octet-stream"
            headers["X-Chunk-SHA256"] = bytes_sha256(binary_body)
        elif json_body is not None:
            data = json.dumps(json_body, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json"

        if extra_headers:
            headers.update(extra_headers)

        req = urllib.request.Request(
            f"{self.base_url}{path}",
            data=data,
            headers=headers,
            method=method,
        )
        try:
            with self._opener.open(req, timeout=self.timeout) as resp:
                raw = resp.read(max_response_bytes + 1)
                if len(raw) > max_response_bytes:
                    raise RemoteSessionError(
                        "REMOTE_SESSION_OUTPUT_INVALID",
                        "Remote session response exceeded size limit",
                    )
                if resp.status != 200:
                    raise RemoteSessionError(
                        "REMOTE_SESSION_REJECTED",
                        f"Remote session returned unexpected status {resp.status}",
                    )
                return raw, resp.headers
        except RemoteSessionError:
            raise
        except urllib.error.HTTPError as exc:
            code = exc.code
            detail = ""
            try:
                err_raw = exc.read(4096)
                parsed_err = json.loads(err_raw.decode("utf-8", errors="replace"))
                if isinstance(parsed_err, dict):
                    detail = str(parsed_err.get("error") or parsed_err.get("detail") or "")
            except Exception:
                detail = ""
            finally:
                exc.close()
            if code in {401, 403}:
                raise RemoteSessionError(
                    "REMOTE_SESSION_AUTH_FAILED",
                    "Remote session rejected the Session Key",
                ) from None
            if code >= 500:
                raise RemoteSessionConnectionError(
                    "REMOTE_SESSION_UNAVAILABLE",
                    detail or f"Remote session server error ({code})",
                ) from None
            raise RemoteSessionError(
                "REMOTE_SESSION_REJECTED",
                detail or f"Remote session rejected request ({code})",
            ) from None
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise RemoteSessionConnectionError(
                "REMOTE_SESSION_CONNECTION_FAILED",
                f"Could not reach Kaggle/Colab session: {exc}",
            ) from None

    def _request_json(
        self,
        method: str,
        path: str,
        *,
        json_body: dict[str, Any] | None = None,
        binary_body: bytes | None = None,
        max_response_bytes: int = 256 * 1024,
    ) -> tuple[dict[str, Any], Any]:
        raw, headers = self._request(
            method,
            path,
            json_body=json_body,
            binary_body=binary_body,
            max_response_bytes=max_response_bytes,
        )
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise RemoteSessionError(
                "REMOTE_SESSION_OUTPUT_INVALID",
                "Remote session returned invalid JSON",
            ) from exc
        if not isinstance(parsed, dict):
            raise RemoteSessionError(
                "REMOTE_SESSION_OUTPUT_INVALID",
                "Remote session JSON payload must be an object",
            )
        return parsed, headers

    def health(self) -> dict[str, Any]:
        payload, _ = self._request_json("GET", "/v1/health")
        if payload.get("protocol") != PROTOCOL_VERSION or not payload.get("session_id"):
            raise RemoteSessionError(
                "REMOTE_SESSION_OUTPUT_INVALID",
                "Remote endpoint is not a compatible K-Square Session API",
            )
        return payload

    def create_job(
        self,
        job_id: str,
        *,
        audio_sha256: str,
        audio_bytes: int,
        filename: str,
        whisper_model: str = "medium",
        whisper_profile: str = "lyrics_vad_off",
        enable_demucs: bool = False,
        language: str | None = None,
    ) -> dict[str, Any]:
        safe_job_id = validate_job_id(job_id)
        payload, _ = self._request_json(
            "POST",
            "/v1/jobs",
            json_body={
                "job_id": safe_job_id,
                "audio_sha256": audio_sha256,
                "audio_bytes": int(audio_bytes),
                "filename": Path(filename).name[:120] or "audio.bin",
                "whisper_model": whisper_model,
                "whisper_profile": whisper_profile,
                "enable_demucs": bool(enable_demucs),
                "language": language,
            },
        )
        return payload

    def get_job(self, job_id: str) -> dict[str, Any]:
        safe_job_id = validate_job_id(job_id)
        payload, _ = self._request_json("GET", f"/v1/jobs/{safe_job_id}")
        return payload

    def upload_audio(
        self,
        job_id: str,
        audio_path: Path,
        *,
        initial_received_bytes: int = 0,
        progress_cb: Callable[[int, int], None] | None = None,
    ) -> dict[str, Any]:
        safe_job_id = validate_job_id(job_id)
        total_bytes = audio_path.stat().st_size
        if total_bytes <= 0 or total_bytes > MAX_AUDIO_BYTES:
            raise RemoteSessionError(
                "AUDIO_TOO_LARGE",
                "Audio file is empty or exceeds 100 MiB limit",
            )

        offset = max(0, int(initial_received_bytes))
        last_state: dict[str, Any] = {"received_bytes": offset}
        with audio_path.open("rb") as stream:
            if offset > 0:
                stream.seek(offset)
            while offset < total_bytes:
                chunk = stream.read(CHUNK_BYTES)
                if not chunk:
                    break
                last_state, _ = self._request_json(
                    "PUT",
                    f"/v1/jobs/{safe_job_id}/input/{offset}",
                    binary_body=chunk,
                )
                offset += len(chunk)
                if progress_cb is not None:
                    progress_cb(offset, total_bytes)
        return last_state

    def submit_job(self, job_id: str, *, audio_sha256: str) -> dict[str, Any]:
        safe_job_id = validate_job_id(job_id)
        payload, _ = self._request_json(
            "POST",
            f"/v1/jobs/{safe_job_id}/submit",
            json_body={"audio_sha256": audio_sha256},
        )
        return payload

    def download_result(self, job_id: str) -> dict[str, Any]:
        safe_job_id = validate_job_id(job_id)
        raw, headers = self._request(
            "GET",
            f"/v1/jobs/{safe_job_id}/result",
            max_response_bytes=MAX_RESULT_BYTES,
        )
        expected_sha = headers.get("X-Result-SHA256")
        if not expected_sha or bytes_sha256(raw) != expected_sha.strip().lower():
            raise RemoteSessionError(
                "REMOTE_SESSION_OUTPUT_INVALID",
                "Remote result SHA-256 verification failed",
            )
        try:
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise RemoteSessionError(
                "REMOTE_SESSION_OUTPUT_INVALID",
                "Remote result is not valid JSON",
            ) from exc
        if not isinstance(payload, dict) or not isinstance(payload.get("segments"), list):
            raise RemoteSessionError(
                "REMOTE_SESSION_OUTPUT_INVALID",
                "Remote result JSON must contain a segments list",
            )
        return payload

    def transcribe_audio(
        self,
        job_id: str,
        audio_path: Path,
        *,
        whisper_model: str = "medium",
        whisper_profile: str = "lyrics_vad_off",
        enable_demucs: bool = False,
        language: str | None = None,
        poll_interval: float = 2.0,
        max_wait: float = 1800.0,
        progress_cb: Callable[[dict[str, Any]], None] | None = None,
    ) -> dict[str, Any]:
        self.health()
        total_bytes = audio_path.stat().st_size
        audio_sha = file_sha256(audio_path)

        state = self.create_job(
            job_id,
            audio_sha256=audio_sha,
            audio_bytes=total_bytes,
            filename=audio_path.name,
            whisper_model=whisper_model,
            whisper_profile=whisper_profile,
            enable_demucs=enable_demucs,
            language=language,
        )
        status = state.get("status")
        if status == "receiving":
            received = int(state.get("received_bytes") or 0)
            if received < total_bytes:
                self.upload_audio(
                    job_id,
                    audio_path,
                    initial_received_bytes=received,
                )
            state = self.submit_job(job_id, audio_sha256=audio_sha)
            status = state.get("status")

        deadline = time.monotonic() + max(10.0, float(max_wait))
        sleep_seconds = max(0.05, float(poll_interval))
        while status in {"queued", "running"}:
            if progress_cb is not None:
                progress_cb(state)
            if time.monotonic() >= deadline:
                raise RemoteSessionConnectionError(
                    "REMOTE_SESSION_TIMEOUT",
                    "Timed out waiting for Kaggle/Colab transcription",
                )
            time.sleep(sleep_seconds)
            state = self.get_job(job_id)
            status = state.get("status")

        if status == "error":
            err_msg = str(state.get("error") or "Remote transcription failed")
            raise RemoteSessionError("REMOTE_SESSION_JOB_FAILED", err_msg)
        if status != "complete":
            raise RemoteSessionError(
                "REMOTE_SESSION_OUTPUT_INVALID",
                f"Unexpected remote job status: {status}",
            )

        if progress_cb is not None:
            progress_cb(state)
        return self.download_result(job_id)
