# AI Lyrics/Subtitles Backend

This document covers the new lyrics/subtitle backend path in `ai-media-service`.
The legacy `/api/transcribe` endpoint remains unchanged and should be treated as
the existing compatibility path.

## Safety Defaults

- Real Whisper runtime is disabled by default.
- Demucs is not run automatically.
- Celery async lyrics jobs are disabled by default.
- Unit tests use fakes/mocks and do not run real Whisper, Demucs, Redis broker
  work, or internet-backed LRCLib calls.
- Subtitle artifacts are stored as files under `outputs/<task_id>/`.
- SQLite stores job metadata, route, warnings, confidence summaries, and output
  file paths only. It does not store full SRT/VTT/LRC subtitle contents.

## API Endpoints

### `POST /api/ai-media/lyrics/plan`

Lightweight planning endpoint. It accepts an uploaded audio file or `audio_path`,
optional `title`, optional `artist`, `requested_outputs`, and `profile`.

It returns route planning information and, when LRCLib synced lyrics are found
with sufficient confidence, DIRECT_LRC formatted outputs.

### `POST /api/ai-media/lyrics/jobs`

Creates a lightweight lyrics job. By default this runs synchronously in-process
and returns `202` after the current lightweight job work is complete.

When `async_mode=true`, `ENABLE_LYRICS_ASYNC=true`, or a trusted
`media_file_id` is supplied, the endpoint enqueues
`ai_media.process_lyrics_job` and returns quickly with `status=QUEUED`.

`media_file_id` is the normal Media Core integration contract. The worker
fetches that file through Media Core's private internal source endpoint using
`AI_MEDIA_INTERNAL_SECRET`. Media Core streams through its storage provider, so
the same contract works for local files and private MinIO objects.

### `GET /api/ai-media/lyrics/jobs/{task_id}`

Returns status metadata for the job. The lookup checks in-memory state first and
falls back to SQLite lyrics job metadata.

### `GET /api/ai-media/lyrics/jobs/{task_id}/result`

Returns the job result metadata. For in-memory completed jobs this may include
inline outputs for compatibility. Persisted fallback results return summaries and
`output_files` paths, not reloaded subtitle contents.

### `GET /api/ai-media/lyrics/jobs/{task_id}/outputs/{format}`

Downloads a persisted output artifact. Supported formats are:

- `srt`
- `vtt`
- `lrc`
- `json`

The endpoint validates the requested format and resolves stored paths safely
under the configured output directory. It does not expose arbitrary filesystem
paths and does not read subtitle contents from SQLite.

### Output Contract

Job creation, status, and result payloads expose the same artifact summary:

```json
{
  "output_files": {
    "lrc": "outputs/<task_id>/result.lrc",
    "srt": "outputs/<task_id>/result.srt",
    "vtt": "outputs/<task_id>/result.vtt",
    "json": "outputs/<task_id>/result.json"
  },
  "artifacts_available": true,
  "output_status": "AVAILABLE",
  "output_warning": null
}
```

`output_files` contains only formats that were requested and successfully
written. `output_status` is `AVAILABLE`, `NOT_GENERATED`, `PENDING`, or
`FAILED`.

A job can be `COMPLETED` with `output_status=NOT_GENERATED`. This means
orchestration finished but no timed artifact could be produced. With the
default safe configuration, `AI_ONLY` needs a configured Whisper timeline
provider; otherwise the response includes an `output_warning` and no task
output directory is created. The service does not create fake output files.

### Legacy `POST /api/transcribe`

This endpoint is the existing legacy transcription flow. The lyrics/subtitle
pipeline work in this document does not replace or modify that behavior.

## Route Behavior

### DIRECT_LRC

Used when a lyrics provider returns synced lyrics with high confidence. The
pipeline parses LRC, cleans blank/low-quality cues, formats requested outputs,
persists files, and stores metadata/output paths.

### ALIGN_EXTERNAL_LYRICS

Used when external plain lyrics are available but synced timings are not. The
runtime can align those lyrics against an injected or explicitly configured
Whisper word timeline. Runtime source/profile selection can choose between raw
audio and an existing Demucs vocals timeline when candidates are provided.

Default runtime remains unavailable unless explicitly injected/configured.

### AI_ONLY

Used when no external lyrics are available. It consumes an already-provided
Whisper word timeline, groups words into readable cues, applies the Whisper
quality filter, formats requested outputs, persists files, and stores metadata.

The AI_ONLY service does not call Whisper itself.

### Cache Hit

Lyrics jobs use `audio_sha256` plus a stable request signature for metadata cache
lookup. The signature includes normalized requested outputs, profile, title,
artist, query source, and query confidence. Cache hits return existing output
file paths when all requested files still exist and resolve safely under the
output directory.

### Progress Events

The new lyrics job flow can emit best-effort structured progress events. If no
emitter is configured, behavior is unchanged. If publishing fails, the job
continues.

Common stages include:

- `task_created`
- `queued`
- `started`
- `fetching_input`
- `cache_check_started`
- `cache_hit`
- `cache_miss`
- `lyrics_search_started`
- `route_decided`
- `direct_lrc_used`
- `source_selection_started`
- `source_selection_done`
- `source_selection_inconclusive`
- `alignment_started`
- `alignment_done`
- `low_confidence`
- `formatting_started`
- `formatting_done`
- `subtitle_done`
- `task_failed`

Progress is monotonic. Failed jobs stop at at most `99`; only a completed job
reports `100`.

Progress payloads should contain small JSON-safe metadata only, not full lyrics
or subtitle bodies.

## Environment And Runtime Config

Defaults are conservative.

| Variable | Default | Notes |
| --- | --- | --- |
| `ENABLE_LYRICS_ASYNC` | `false` | Enqueue new lyrics jobs to Celery when true. |
| `CELERY_BROKER_URL` | Redis DB 0 | Celery broker. |
| `CELERY_RESULT_BACKEND` | Redis DB 1 | Temporary Celery result metadata. |
| `AI_DEVICE` | `auto` | `auto`, `cpu`, or `cuda`. |
| `AI_WORKER_CONCURRENCY` | `1` | Keep at one for the GPU worker. |
| `AI_JOB_SOFT_TIME_LIMIT` | `3300` | Soft task time limit in seconds. |
| `AI_JOB_HARD_TIME_LIMIT` | `3600` | Hard task time limit in seconds. |
| `AI_MAX_AUDIO_BYTES` | `104857600` | Maximum acquired input size. |
| `AI_MAX_AUDIO_DURATION_SECONDS` | `1800` | Maximum probed duration. |
| `AI_TEMP_ROOT` | managed input temp | Staged input and Demucs work. |
| `MEDIA_CORE_INTERNAL_URL` | `http://localhost:4002` | Host worker Media Core URL. |
| `AI_MEDIA_INTERNAL_SECRET` | unset | Must match Media Core. |
| `AI_MOCK_PROCESSING_ENABLED` | `false` | Explicit contract-smoke artifacts; never enable for normal processing. |
| `ENABLE_REAL_WHISPER` | `false` | Allows config construction only; real provider still needs explicit engine wiring. |
| `WHISPER_MODEL` | `medium` | Manual/runtime Whisper model name. |
| `WHISPER_DEVICE` | `auto` | Manual/runtime Whisper device. |
| `WHISPER_COMPUTE_TYPE` | empty | Optional Faster-Whisper compute type. |
| `WHISPER_PROFILE` | `lyrics_vad_off` | Named profile for lyrics transcription. |
| `ENABLE_DEMUCS` | `false` | Demucs config flag only; Demucs is not auto-run. |
| `DEMUCS_MODEL` | `htdemucs` | Manual Demucs model default. |
| `DEMUCS_DEVICE` | `auto` | Manual Demucs device default. |
| `OUTPUT_DIR` | `outputs` | Generic output directory fallback. |
| `AI_MEDIA_OUTPUT_DIR` | unset | Takes precedence over `OUTPUT_DIR` when set. |
| `LYRICS_DB_PATH` | existing database path | Optional lyrics metadata DB path override. |

Windows notes:

- Ensure FFmpeg is available on `PATH` before running Demucs manually.
- If Demucs is installed inside the service virtual environment, ensure
  `.venv\Scripts` is on `PATH` so `demucs.exe` can be found.

## Manual Commands

Run commands from the repository root unless noted.

## Docker Profile

The local virtual-environment workflow below remains supported. Docker is an
optional CPU-first runtime and is not started by the default core Compose
command.

Build and start the FastAPI service with Redis:

```powershell
docker compose --profile ai up --build ai-media-service redis
```

Run it in the background:

```powershell
docker compose --profile ai up -d --build ai-media-service redis
```

If host port `6379` is already occupied, override only the published port.
Container-to-container traffic remains `redis:6379`:

```powershell
$env:REDIS_HOST_PORT = "6380"
docker compose --profile ai up -d ai-media-service redis
```

Verify the actual service health route:

```powershell
Invoke-RestMethod http://localhost:8000/api/ai-media/health
```

Docker settings are documented in `.env.docker.example`. Compose uses:

```env
REDIS_URL=redis://redis:6379/0
AI_MEDIA_INPUT_DIR=/app/input
AI_MEDIA_OUTPUT_DIR=/app/outputs
AI_MEDIA_OUTPUT_HOST_PATH=./ai-media-service/outputs
AI_MEDIA_MODELS_DIR=/app/cache/models
AI_MEDIA_DATABASE_PATH=/app/cache/local_transcripts.db
ENABLE_REAL_WHISPER=false
ENABLE_DEMUCS=false
ENABLE_LYRICS_ASYNC=true
```

Inputs and cache/SQLite metadata persist in named Docker volumes. Outputs use
the configurable host bind mount `AI_MEDIA_OUTPUT_HOST_PATH`, safely defaulting
to `./ai-media-service/outputs`. Compose maps that directory to `/app/outputs`.
The Windows worker started from `ai-media-service` uses
`AI_MEDIA_OUTPUT_DIR=outputs`, so the API and worker share the same physical
artifact directory. Do not point the two settings at different host folders.
Media Core supplies `media_file_id`; the worker fetches the private internal
Media Core stream using the shared internal secret. Local and MinIO-backed
media therefore use the same contract.
Whisper and Demucs model weights are not downloaded during image build. Any
explicit runtime download is stored in the cache volume.

The image can still be large because the existing requirements include
PyTorch and Demucs dependencies even while those processing paths are
disabled.

This profile does not configure GPU access. Demucs and real Whisper remain
disabled in the container. The Windows host worker is the primary GPU path.

To connect Docker media-core-service to this container:

```powershell
$env:AI_MEDIA_INTEGRATION_ENABLED = "true"
docker compose --profile ai up -d --build
```

Compose already supplies the internal AI URL and source secret. Real
Whisper and Demucs remain disabled, so a valid contract smoke job may complete
with `output_status=NOT_GENERATED` and a warning instead of artifacts.

If import or audio-library errors occur, inspect:

```powershell
docker compose --profile ai logs ai-media-service
```

The image includes FFmpeg, `libsndfile`, and the existing Python
`requirements.txt`. It intentionally does not pre-warm models.

### Start API

```powershell
cd .\ai-media-service
.\.venv\Scripts\python.exe -m uvicorn ai_lyric_system.api_server.main_api:app --reload --port 8000
```

### Primary Windows RTX 4050 Worker

Start Redis and activate the existing environment:

```powershell
docker compose --profile ai up -d redis
cd .\ai-media-service
.\.venv\Scripts\Activate.ps1
python -m ai_lyric_system.hardware.gpu_diagnostics
```

The preflight must report `cuda_available: true`. Configure the host worker
locally; do not commit these values:

```powershell
$env:CELERY_BROKER_URL = "redis://localhost:6379/0"
$env:CELERY_RESULT_BACKEND = "redis://localhost:6379/1"
$env:REDIS_URL = "redis://localhost:6379/0"
$env:MEDIA_CORE_INTERNAL_URL = "http://localhost:4002"
$env:AI_MEDIA_INTERNAL_SECRET = "<same local secret as media-core>"
$env:ENABLE_LYRICS_ASYNC = "true"
$env:ENABLE_REAL_WHISPER = "true"
$env:AI_DEVICE = "cuda"
$env:WHISPER_MODEL = "medium"
$env:WHISPER_COMPUTE_TYPE = "float16"
$env:ENABLE_DEMUCS = "false"
```

The Docker API and Windows worker intentionally use separate SQLite files.
Every Celery message contains a versioned execution specification with the
task ID, Media Core file ID, requested outputs, profile, and query metadata.
Redis carries cross-runtime status, monotonic progress, failure and artifact
metadata, plus the duplicate-execution lock. API polling mirrors Redis state
into the API container's local SQLite record.

The API may still be run locally for debugging:

```powershell
python -m uvicorn ai_lyric_system.api_server.main_api:app --host 0.0.0.0 --port 8000
```

Run the Windows-safe worker in another activated terminal:

```powershell
celery -A ai_lyric_system.ai_worker.celery_app:celery_app worker --loglevel=info --pool=solo --concurrency=1
```

Celery uses late acknowledgement, worker-lost rejection, prefetch `1`, two
retries for transient Media Core failures, and no retry for deterministic input
errors. Completed/running jobs are protected from duplicate execution.
Temporary inputs and Demucs work are removed after success/failure. Artifacts
are written atomically and incomplete output directories are removed.

For a short CPU/Celery contract smoke without model downloads, explicitly set
`AI_MOCK_PROCESSING_ENABLED=true`. The input is still fetched, size-limited,
and probed before deterministic non-production artifacts are written. This
mode is disabled by default and must not be used as real transcription.

### Focused Backend Tests

```powershell
.\ai-media-service\.venv\Scripts\python.exe -m pytest ai-media-service\test\test_lyrics_jobs_api.py ai-media-service\test\test_lyrics_jobs_celery.py ai-media-service\test\test_lyrics_output_download_api.py ai-media-service\test\test_ai_only_transcription.py ai-media-service\test\test_align_external_job_flow.py ai-media-service\test\test_manual_whisper_input_diagnostic.py ai-media-service\test\test_demucs_runtime.py ai-media-service\test\test_settings.py
```

### Full Regression

```powershell
.\ai-media-service\.venv\Scripts\python.exe -m pytest ai-media-service\test
```

### Manual LRCLib Planning Test

This calls the running API server and may use real LRCLib/internet.

```powershell
.\ai-media-service\.venv\Scripts\python.exe .\ai-media-service\scripts\manual_plan_lrclib.py --audio-path "input\song.mp3" --title "Let Her Go" --artist "Passenger" --requested-outputs srt,vtt,lrc,json
```

### Manual Whisper Timeline Smoke

This can load a Whisper model and use CPU/GPU. Use short audio, ideally 10-30
seconds.

```powershell
.\ai-media-service\.venv\Scripts\python.exe .\ai-media-service\scripts\manual_whisper_timeline_smoke.py --audio-path "input\short_test.mp3" --model medium
```

### Manual Lyrics Job Whisper Smoke: AI_ONLY

This does not call LRCLib and does not run Demucs.

```powershell
.\ai-media-service\.venv\Scripts\python.exe .\ai-media-service\scripts\manual_lyrics_job_whisper_smoke.py --audio-path "input\short_test.mp3" --mode ai_only --model medium --requested-outputs srt,vtt,lrc,json
```

This is the deterministic local path for verifying real output persistence.
On success it writes:

```text
outputs/manual-<task_id>/result.srt
outputs/manual-<task_id>/result.vtt
outputs/manual-<task_id>/result.lrc
outputs/manual-<task_id>/result.json
```

The normal API remains conservative: `ENABLE_REAL_WHISPER=false` by default,
and enabling the flag only permits runtime configuration; the required engine
wiring and model dependencies must also be available.

### Manual Lyrics Job Whisper Smoke: ALIGN_EXTERNAL_LYRICS

```powershell
.\ai-media-service\.venv\Scripts\python.exe .\ai-media-service\scripts\manual_lyrics_job_whisper_smoke.py --audio-path "input\short_test.mp3" --mode align_external --lyrics-file "lyrics.txt" --model medium --requested-outputs srt,vtt,lrc,json
```

### Manual Demucs Separation

This can use CPU/GPU and may take time. It only creates a vocals file for manual
diagnostics and does not integrate Demucs into jobs.

```powershell
.\ai-media-service\.venv\Scripts\python.exe .\ai-media-service\scripts\manual_demucs_separate.py --audio-path "input\song.mp3" --model htdemucs --device auto
```

Expected normalized output:

```text
outputs/demucs/<audio_sha256>/vocals.wav
```

### Manual Raw vs Demucs/Profile Diagnostic

This compares raw audio and an existing vocals file. It does not run Demucs.

```powershell
.\ai-media-service\.venv\Scripts\python.exe .\ai-media-service\scripts\manual_whisper_input_diagnostic.py --raw-audio-path "input\song.mp3" --vocals-audio-path "outputs\demucs\<audio_sha256>\vocals.wav" --profile all --lyrics-file "lyrics.txt"
```

If the vocals file was created by `manual_demucs_separate.py`, it can be located
automatically without running Demucs:

```powershell
.\ai-media-service\.venv\Scripts\python.exe .\ai-media-service\scripts\manual_whisper_input_diagnostic.py --raw-audio-path "input\song.mp3" --auto-vocals-path-from-raw --profile all --lyrics-file "lyrics.txt"
```

### Output Download Test

With a running API server and a completed `task_id`:

```powershell
curl.exe -L "http://localhost:8000/api/ai-media/lyrics/jobs/<task_id>/outputs/srt"
curl.exe -L "http://localhost:8000/api/ai-media/lyrics/jobs/<task_id>/outputs/vtt"
curl.exe -L "http://localhost:8000/api/ai-media/lyrics/jobs/<task_id>/outputs/lrc"
curl.exe -L "http://localhost:8000/api/ai-media/lyrics/jobs/<task_id>/outputs/json"
```

## Optional Future Work

These are not required for the current backend completion:

- Production broker/worker deployment hardening for lyrics jobs.
- Real Whisper provider auto-wiring behind explicit operator config.
- Automated Demucs source generation in a future controlled runtime path.
- Frontend integration for job creation, progress display, and output download.
- Operational retention policy for old `outputs/<task_id>/` folders.
