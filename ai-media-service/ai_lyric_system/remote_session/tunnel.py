"""Pinned Cloudflare Quick Tunnel wrapper for Kaggle/Colab notebook sessions."""
from __future__ import annotations

import hashlib
import os
from pathlib import Path
import re
import subprocess
import threading
import urllib.request


CLOUDFLARED_VERSION = "2026.10.7"
CLOUDFLARED_URL = (
    f"https://github.com/cloudflare/cloudflared/releases/download/"
    f"{CLOUDFLARED_VERSION}/cloudflared-linux-amd64"
)
CLOUDFLARED_SHA256 = "1f99fb518b83dec2ba8d870a7cc991d82a77e6196295a3d2754ba17ab9f1872"


def prepare_cloudflared(directory: Path | str) -> Path:
    target_dir = Path(directory)
    target_dir.mkdir(parents=True, exist_ok=True)
    target = target_dir / f"cloudflared-{CLOUDFLARED_VERSION}"
    if target.is_symlink():
        raise ValueError("Unsafe cloudflared path")
    if target.exists():
        if hashlib.sha256(target.read_bytes()).hexdigest() != CLOUDFLARED_SHA256:
            raise ValueError("Existing cloudflared binary SHA-256 mismatch")
        target.chmod(0o700)
        return target

    tmp = target_dir / f"cloudflared-{CLOUDFLARED_VERSION}.download"
    if tmp.exists():
        tmp.unlink()
    digest = hashlib.sha256()
    size = 0
    with urllib.request.urlopen(CLOUDFLARED_URL, timeout=60) as resp, tmp.open("xb") as out:
        while True:
            block = resp.read(1024 * 1024)
            if not block:
                break
            size += len(block)
            if size > 128 * 1024 * 1024:
                raise ValueError("cloudflared download exceeded size limit")
            digest.update(block)
            out.write(block)
    if digest.hexdigest() != CLOUDFLARED_SHA256:
        tmp.unlink(missing_ok=True)
        raise ValueError("cloudflared SHA-256 mismatch; refusing to execute")
    tmp.chmod(0o700)
    tmp.replace(target)
    return target


class QuickTunnel:
    """Starts cloudflared quick tunnel pointing only at local 127.0.0.1:<port>."""

    def __init__(self, binary: Path, port: int, *, timeout_seconds: float = 45.0) -> None:
        if type(port) is not int or not 1 <= port <= 65535:
            raise ValueError("Invalid local port")
        config = Path(binary).parent / "quick-tunnel-empty.yml"
        config.write_text("{}\n", encoding="utf-8")
        # Strip notebook secret env vars before spawning tunnel subprocess.
        env = {
            k: v
            for k, v in os.environ.items()
            if not k.startswith(("HF_", "KAGGLE_", "KSQUARE_", "COLAB_", "GEMINI_", "OPENAI_"))
        }
        self.process = subprocess.Popen(
            [
                str(binary),
                "tunnel",
                "--config",
                str(config),
                "--no-autoupdate",
                "--url",
                f"http://127.0.0.1:{port}",
                "--http-host-header",
                f"127.0.0.1:{port}",
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            env=env,
        )
        self.url: str | None = None
        self._ready = threading.Event()

        def _drain() -> None:
            while self.process.stdout:
                line = self.process.stdout.readline(16384)
                if not line:
                    break
                match = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com\b", line)
                if match and self.url is None:
                    self.url = match.group(0)
                    self._ready.set()

        self._thread = threading.Thread(target=_drain, daemon=True)
        self._thread.start()
        if not self._ready.wait(timeout_seconds):
            self.close()
            raise RuntimeError(
                f"Quick Tunnel unavailable; no URL ready within {timeout_seconds:.0f}s."
            )

    def close(self) -> None:
        if self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait(timeout=5)
        if self.process.stdout:
            self.process.stdout.close()
