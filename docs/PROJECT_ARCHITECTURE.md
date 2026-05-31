# Project Architecture

## Target Root Layout

```txt
K-Square-Streaming-Platform/
|-- frontend/
|-- api-gateway/
|-- auth-service/
|-- media-core-service/
|-- payment-service/
|-- search-service/
|-- ai-media-service/
|-- docs/
|-- infra/
`-- docker-compose.yml
```

## Architecture Decisions

- The platform uses `media-core-service`, not `music-core-service`, because it can handle media, audio, video, lyrics, and subtitles, not only music.
- `ai-media-service` is treated as an internal AI processing service.
- The frontend should normally call `api-gateway`, not individual backend services directly.
- `media-core-service` owns public media metadata and orchestrates AI lyrics/subtitle jobs.
- `ai-media-service` does not own users, payment, playlists, or platform media metadata.

## Normal AI Lyrics/Subtitle Flow

```txt
frontend
-> api-gateway
-> media-core-service
-> ai-media-service
```

## Current AI Media Service State

`ai-media-service` already contains the completed AI lyrics/subtitle backend core:

- `DIRECT_LRC`
- `ALIGN_EXTERNAL_LYRICS`
- `AI_ONLY`
- Output persistence under `outputs/<task_id>/result.srt|vtt|lrc|json`
- SQLite metadata/cache
- Output download endpoint
- Progress events
- Runtime source/profile selection foundation
- Celery async foundation for lyrics jobs
- Config/env for Whisper, Demucs, and output handling
- Manual Whisper smoke scripts
- Manual Demucs separation
- Raw vs Demucs/profile diagnostics
- AI_ONLY Whisper quality filter
- `README_AI_LYRICS.md`

The legacy `/api/transcribe` behavior remains unchanged.
