# Lyrics Jobs Celery Async Smoke

The new lyrics job async path is opt-in. By default, `ENABLE_LYRICS_ASYNC` is
false and `POST /api/ai-media/lyrics/jobs` keeps using the synchronous
lightweight execution path.

Manual smoke outline:

1. Start the broker already used by this service, for example Redis at
   `REDIS_URL=redis://localhost:6379/0`.
2. Start the API server from `ai-media-service`:
   `python -m uvicorn ai_lyric_system.api_server.main_api:app --reload --port 8000`
3. Start a worker that includes both legacy and lyrics task modules:
   `celery -A ai_lyric_system.ai_worker.celery_app worker --loglevel=info --pool=solo`
4. Enable async lyrics jobs only for the process where you want async behavior:
   `ENABLE_LYRICS_ASYNC=true`
5. Submit `POST /api/ai-media/lyrics/jobs` as usual. The response should return
   a `task_id` quickly with `status=PROCESSING`; status/result/download endpoints
   continue to read from in-memory state first and SQLite metadata fallback.

This smoke path does not enable real Whisper or Demucs by itself. Those remain
controlled by the separate opt-in runtime provider configuration.
