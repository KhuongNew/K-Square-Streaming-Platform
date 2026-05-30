from __future__ import annotations

import sys

from ai_lyric_system.main import run_cli


if __name__ == "__main__":
    sys.exit(run_cli())
#uvicorn ai_lyric_system.api_server.main_api:app --reload --port 8000
#celery -A ai_lyric_system.ai_worker.celery_app worker --loglevel=info --pool=solo
#.\.venv\Scripts\activate