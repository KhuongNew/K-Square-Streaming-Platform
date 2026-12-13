"""Generate Kaggle & Google Colab Session API notebooks from remote_session sources."""
from __future__ import annotations

import json
from pathlib import Path
import textwrap


SERVICE_ROOT = Path(__file__).resolve().parents[1]
REMOTE_DIR = SERVICE_ROOT / "ai_lyric_system" / "remote_session"
NOTEBOOKS_DIR = SERVICE_ROOT / "notebooks"

EMBED_MODULES = (
    "contract.py",
    "tunnel.py",
    "notebook_runner.py",
    "server.py",
)


def _cell(cell_type: str, source: str, cell_id: str) -> dict:
    lines = source.rstrip("\n").splitlines(keepends=True)
    return {
        "cell_type": cell_type,
        "id": cell_id,
        "metadata": {},
        **({"execution_count": None, "outputs": []} if cell_type == "code" else {}),
        "source": lines,
    }


def _notebook_document(cells: list[dict], *, platform: str) -> dict:
    return {
        "nbformat": 4,
        "nbformat_minor": 5,
        "metadata": {
            "kernelspec": {
                "display_name": "Python 3",
                "language": "python",
                "name": "python3",
            },
            "language_info": {"name": "python", "version": "3.11"},
            **({"accelerator": "GPU"} if platform == "colab" else {}),
        },
        "cells": cells,
    }


def _load_embedded_sources() -> dict[str, str]:
    return {
        name: (REMOTE_DIR / name).read_text(encoding="utf-8")
        for name in EMBED_MODULES
    }


def _build_common_cells(platform: str) -> list[tuple[str, str]]:
    embedded = _load_embedded_sources()
    working_dir = (
        "/kaggle/working/ksquare-ai-session"
        if platform == "kaggle"
        else "/content/ksquare-ai-session"
    )
    if platform == "kaggle":
        cell1 = textwrap.dedent(
            """\
            # Cell 1 — Install lightweight GPU inference dependencies (run once per session)
            import subprocess
            import sys

            INSTALL_DEMUCS = True  # Set False if you never need vocal separation

            subprocess.check_call([
                sys.executable, "-m", "pip", "install", "-q", "--upgrade",
                "faster-whisper>=1.1.0", "ctranslate2>=4.5.0",
            ])
            if INSTALL_DEMUCS:
                subprocess.check_call([
                    sys.executable, "-m", "pip", "install", "-q", "--upgrade", "demucs",
                ])

            import torch
            print("PyTorch:", torch.__version__, "| CUDA available:", torch.cuda.is_available())
            if torch.cuda.is_available():
                print("GPU:", torch.cuda.get_device_name(0))
            """
        )
    else:
        cell1 = textwrap.dedent(
            """\
            # Cell 1 — Install GPU inference dependencies & ffmpeg (run once per Colab runtime)
            import subprocess
            import sys

            INSTALL_DEMUCS = True  # Set False if you never need vocal separation

            subprocess.check_call(["apt-get", "-qq", "update"])
            subprocess.check_call(["apt-get", "-qq", "install", "-y", "ffmpeg"])
            subprocess.check_call([
                sys.executable, "-m", "pip", "install", "-q", "--upgrade",
                "faster-whisper>=1.1.0", "ctranslate2>=4.5.0",
            ])
            if INSTALL_DEMUCS:
                subprocess.check_call([
                    sys.executable, "-m", "pip", "install", "-q", "--upgrade", "demucs",
                ])

            import torch
            print("PyTorch:", torch.__version__, "| CUDA available:", torch.cuda.is_available())
            if torch.cuda.is_available():
                print("GPU:", torch.cuda.get_device_name(0))
            """
        )

    cell2 = textwrap.dedent(
        f"""\
        # Cell 2 — Session configuration
        from pathlib import Path

        PLATFORM = {platform!r}
        RUNTIME_DIR = Path("/tmp/ksquare-session-runtime")
        WORKING_DIR = Path({working_dir!r})
        CLOUDFLARED_DIR = Path("/tmp/ksquare-cloudflared")
        MAX_PENDING = 4

        RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
        WORKING_DIR.mkdir(parents=True, exist_ok=True)
        print("Configured platform:", PLATFORM, "| Working dir:", WORKING_DIR)
        """
    )

    cell3 = (
        "# Cell 3 — Write embedded K-Square Session API server files\n"
        "import sys\n\n"
        'if globals().get("KSQUARE_SESSION_ACTIVE", False):\n'
        '    raise RuntimeError("Stop Cell 5 before updating embedded runtime files.")\n\n'
        f"EMBEDDED_SOURCES = {embedded!r}\n\n"
        "for filename, code in EMBEDDED_SOURCES.items():\n"
        '    (RUNTIME_DIR / filename).write_text(code, encoding="utf-8")\n\n'
        "if str(RUNTIME_DIR) not in sys.path:\n"
        "    sys.path.insert(0, str(RUNTIME_DIR))\n\n"
        'print("Embedded runtime ready:", sorted(EMBEDDED_SOURCES))\n'
    )

    if platform == "kaggle":
        cell4 = textwrap.dedent(
            """\
            # Cell 4 — Load KSQUARE_SESSION_KEY secret & verify GPU (never prints secret)
            from getpass import getpass
            from notebook_runner import detect_gpu_info
            from contract import validate_session_key

            _raw_key = ""
            try:
                from kaggle_secrets import UserSecretsClient
                _raw_key = UserSecretsClient().get_secret("KSQUARE_SESSION_KEY")
            except Exception:
                _raw_key = getpass("Enter KSQUARE_SESSION_KEY (32-256 chars): ")

            KSQUARE_SESSION_KEY = validate_session_key(_raw_key)
            del _raw_key
            GPU_INFO = detect_gpu_info()
            print("GPU preflight:", GPU_INFO, "| Session key validated (not printed).")
            """
        )
    else:
        cell4 = textwrap.dedent(
            """\
            # Cell 4 — Load KSQUARE_SESSION_KEY secret & verify GPU (never prints secret)
            from getpass import getpass
            from notebook_runner import detect_gpu_info
            from contract import validate_session_key

            _raw_key = ""
            try:
                from google.colab import userdata
                _raw_key = userdata.get("KSQUARE_SESSION_KEY") or ""
            except Exception:
                _raw_key = ""

            if not _raw_key:
                _raw_key = getpass("Enter KSQUARE_SESSION_KEY (32-256 chars): ")

            KSQUARE_SESSION_KEY = validate_session_key(_raw_key)
            del _raw_key
            GPU_INFO = detect_gpu_info()
            print("GPU preflight:", GPU_INFO, "| Session key validated (not printed).")
            """
        )

    cell5 = textwrap.dedent(
        """\
        # Cell 5 — Start Session API + Cloudflare Quick Tunnel (keep this cell running)
        from server import RemoteSessionServer, RemoteSessionService
        from tunnel import QuickTunnel, prepare_cloudflared

        if globals().get("KSQUARE_SESSION_ACTIVE", False):
            raise RuntimeError("K-Square Session API is already running in this notebook.")

        service = RemoteSessionService(
            WORKING_DIR,
            KSQUARE_SESSION_KEY,
            platform=PLATFORM,
            max_pending=MAX_PENDING,
        )
        http_server = RemoteSessionServer(service)
        tunnel = None
        KSQUARE_SESSION_ACTIVE = True

        try:
            cf_bin = prepare_cloudflared(CLOUDFLARED_DIR)
            tunnel = QuickTunnel(cf_bin, http_server.server_port)
            print("=" * 68, flush=True)
            print("URL Session API:", tunnel.url, flush=True)
            print("Paste this URL + your KSQUARE_SESSION_KEY into K-Square Admin -> AI Lyrics.", flush=True)
            print("Keep this cell running while K-Square sends AI jobs.", flush=True)
            print("=" * 68, flush=True)
            http_server.serve_forever()
        except KeyboardInterrupt:
            print("Stopped K-Square Session API cleanly.")
        finally:
            if tunnel is not None:
                tunnel.close()
            http_server.server_close()
            service.close()
            KSQUARE_SESSION_ACTIVE = False
        """
    )

    return [
        ("Cell 1 — Install GPU dependencies", cell1),
        ("Cell 2 — Session config", cell2),
        ("Cell 3 — Embedded runtime", cell3),
        ("Cell 4 — Secrets & GPU check", cell4),
        ("Cell 5 — Start Quick Tunnel", cell5),
    ]


def build_notebook(platform: str, output_path: Path | None = None) -> Path:
    if platform not in {"kaggle", "colab"}:
        raise ValueError(f"Unsupported platform: {platform}")
    title = (
        "K-Square AI Lyrics Session API — Kaggle (T4/P100)"
        if platform == "kaggle"
        else "K-Square AI Lyrics Session API — Google Colab (T4)"
    )
    intro = (
        f"# {title}\n\n"
        "Import this notebook once and reuse it whenever K-Square needs GPU lyrics generation "
        "(`ALIGN_EXTERNAL_LYRICS` or `AI_ONLY`).\n"
        "Songs that already have synced LRCLib lyrics (`DIRECT_LRC`) finish locally in <1s without needing this notebook.\n\n"
        "1. Enable **GPU** and **Internet**.\n"
        "2. Add secret `KSQUARE_SESSION_KEY` (32–256 chars `A-Za-z0-9_-`).\n"
        "3. Run Cells 1 → 5 in order. Copy the printed `https://...trycloudflare.com` URL into **Admin → AI Lyrics**."
    )
    cells = [_cell("markdown", intro, f"ksquare-{platform}-00")]
    for idx, (heading, code) in enumerate(_build_common_cells(platform), start=1):
        compile(code, f"{platform}-cell-{idx}", "exec")
        cells.append(_cell("markdown", f"## {heading}", f"ksquare-{platform}-{idx:02d}-md"))
        cells.append(_cell("code", code, f"ksquare-{platform}-{idx:02d}-code"))

    doc = _notebook_document(cells, platform=platform)
    target = output_path or (NOTEBOOKS_DIR / f"ksquare_ai_session_{platform}.ipynb")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return target


def build_all(output_dir: Path | None = None) -> list[Path]:
    out_dir = output_dir or NOTEBOOKS_DIR
    return [
        build_notebook("kaggle", out_dir / "ksquare_ai_session_kaggle.ipynb"),
        build_notebook("colab", out_dir / "ksquare_ai_session_colab.ipynb"),
    ]


if __name__ == "__main__":
    generated = build_all()
    for p in generated:
        print("Generated:", p)
