FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      ffmpeg \
      libsndfile1 \
      libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN python -m pip install --upgrade pip \
    && python -m pip install -r requirements.txt

COPY ai_lyric_system ./ai_lyric_system

RUN mkdir -p /app/input /app/outputs /app/cache/models \
    && ln -s /app/cache/local_transcripts.db /app/local_transcripts.db \
    && ln -s /app/cache/models /app/models

EXPOSE 8000

CMD ["python", "-m", "uvicorn", "ai_lyric_system.api_server.main_api:app", "--host", "0.0.0.0", "--port", "8000"]
