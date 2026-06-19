param(
  [string]$RedisPort = "6380",
  [string]$MediaCoreUrl = "http://127.0.0.1:4002",
  [string]$WhisperModel = "medium",
  [string]$Profile = "quality"
)

$ErrorActionPreference = "Stop"

$serviceRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $serviceRoot

$env:REDIS_URL = "redis://127.0.0.1:$RedisPort/0"
$env:CELERY_BROKER_URL = "redis://127.0.0.1:$RedisPort/0"
$env:CELERY_RESULT_BACKEND = "redis://127.0.0.1:$RedisPort/1"

$env:MEDIA_CORE_INTERNAL_URL = $MediaCoreUrl
$env:AI_MEDIA_INTERNAL_SECRET = "ksquare_ai_internal_dev"

$env:AI_MEDIA_OUTPUT_DIR = Join-Path $serviceRoot "outputs"
$env:OUTPUT_DIR = $env:AI_MEDIA_OUTPUT_DIR

$env:ENABLE_LYRICS_ASYNC = "true"
$env:AI_MOCK_PROCESSING_ENABLED = "false"
$env:ENABLE_REAL_WHISPER = "true"

$env:ENABLE_LRCLIB = "true"
$env:LRCLIB_TIMEOUT_SECONDS = "10"
$env:ENABLE_GENIUS = "false"

$env:TRANSCRIBE_PROFILE = $Profile
$env:ENABLE_DEMUCS = "true"

$env:AI_DEVICE = "cuda"
$env:WHISPER_DEVICE = "cuda"
$env:WHISPER_MODEL = $WhisperModel
$env:WHISPER_COMPUTE_TYPE = "int8_float16"
$env:WHISPER_COMPUTE_TYPE_FALLBACK = "int8"

$env:WHISPER_BEAM_SIZE_FAST = "3"
$env:WHISPER_BEAM_SIZE_QUALITY = "5"
$env:WHISPER_WORD_TIMESTAMPS = "true"
$env:WHISPER_CONDITION_ON_PREVIOUS_TEXT = "false"

$env:SUBTITLE_MAX_WORDS_PER_LINE = "9"
$env:SUBTITLE_TARGET_WORDS_MIN = "4"
$env:SUBTITLE_MAX_CHARS_PER_LINE = "42"
$env:SUBTITLE_MIN_DURATION = "0.5"
$env:SUBTITLE_GAP_THRESHOLD = "0.35"

$env:ENABLE_ID3_METADATA = "false"
$env:ENABLE_AUDIO_FINGERPRINT = "false"

Write-Host "Starting AI worker from $serviceRoot"
Write-Host "Redis broker: $env:CELERY_BROKER_URL"
Write-Host "Media Core:   $env:MEDIA_CORE_INTERNAL_URL"
Write-Host "Output dir:   $env:AI_MEDIA_OUTPUT_DIR"

$pythonExe = Join-Path $serviceRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $pythonExe)) {
  $pythonExe = "python"
}

& $pythonExe -m celery `
  -A ai_lyric_system.ai_worker.celery_app:celery_app `
  worker `
  --loglevel=info `
  --pool=solo `
  --concurrency=1
