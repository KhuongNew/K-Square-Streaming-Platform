# Media Core Service

`media-core-service` owns the platform's media catalog and library domain. This
foundation implements media item metadata CRUD and establishes the database
schema for files, artists, albums, genres, playlists, user library activity,
lyrics/subtitle metadata, future AI processing job metadata, and local
audio/cover upload storage.

## Responsibility and Ownership

This service owns:

- media items and audio/video file variants
- local audio and cover image upload metadata and files
- artists, albums, and genres
- playlists, favorites, saved playlists, and play history
- lyrics and subtitle metadata plus external storage paths
- platform-side metadata and orchestration references for AI processing jobs
- best-effort synchronization of media metadata to the derived search index

This service must not handle user credentials, JWT issuance, payment
transactions, search indexes, or AI model execution. User IDs are logical
references to `auth-service`; there are no cross-database foreign keys.

`search-service` owns only derived search documents. Media core remains the
source of truth and publishes create, update, and delete changes over the
search service's internal HTTP indexing API.

## Local Setup

```bash
cd media-core-service
npm install
cp .env.example .env
npm run dev
```

The service listens on port `4002` by default.

## Database Setup

Start the root Docker MySQL service:

```bash
docker compose up -d mysql
```

### Fresh Database

Import the complete media-owned schema from the repository root:

PowerShell:

```powershell
Get-Content -Raw media-core-service/database/schema.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

Bash:

```bash
docker compose exec -T mysql mysql -uroot -pksquare_dev_root \
  < media-core-service/database/schema.sql
```

The schema stores lyrics/subtitle content outside MySQL and keeps only metadata
and storage URLs.

### Upgrade an Existing P3 Database

Run the P4.1 migration once to extend `ai_processing_jobs.route_type` with
`PENDING_ROUTE`.

PowerShell:

```powershell
Get-Content -Raw media-core-service/database/migrations/001-add-pending-route-to-ai-processing-jobs.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

Bash:

```bash
docker compose exec -T mysql mysql -uroot -pksquare_dev_root \
  < media-core-service/database/migrations/001-add-pending-route-to-ai-processing-jobs.sql
```

MySQL enum alteration is not conditionally idempotent in a simple portable SQL
statement. This migration is intended to run once after P3. Running it again
results in the same column definition, but migration history should still treat
it as a one-time upgrade.

Then run the P4.2 migration once to store the requested output formats with
each local AI job:

```powershell
Get-Content -Raw media-core-service/database/migrations/002-add-requested-outputs-to-ai-processing-jobs.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

```bash
docker compose exec -T mysql mysql -uroot -pksquare_dev_root \
  < media-core-service/database/migrations/002-add-requested-outputs-to-ai-processing-jobs.sql
```

Do not reset the MySQL volume merely to apply this migration. Resetting the
volume deletes local media and auth data; only reset when that data can be
discarded.

### Upgrade for Local Uploads

Existing P3/P4 databases must run the P9 migration once:

```powershell
Get-Content -Raw media-core-service/database/migrations/003-add-local-upload-metadata-to-media-files.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

```bash
docker compose exec -T mysql mysql -uroot -pksquare_dev_root \
  < media-core-service/database/migrations/003-add-local-upload-metadata-to-media-files.sql
```

The migration adds upload-specific metadata to `media_files`, permits a null
quality for cover images, and replaces the original unique quality index with
a normal variant index. It is a one-time migration for databases created
before P9. Fresh databases should import `database/schema.sql` instead.

### Upgrade for User Favorites and Playlists

Existing databases created before P31 must run migration `008` once:

```powershell
Get-Content -Raw media-core-service/database/migrations/008_user_library.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

The migration preserves legacy favorite rows in `user_favorites` and updates
the unused playlist foundation columns and constraints. It does not create an
Auth database foreign key.

## User Favorites and Playlists

```txt
POST   /api/media/:mediaId/favorite
DELETE /api/media/:mediaId/favorite
GET    /api/media/favorites?page=1&limit=20&mediaType=AUDIO
GET    /api/media/favorites/ids
POST   /api/media/playlists
GET    /api/media/playlists/me?page=1&limit=20
GET    /api/media/playlists/:playlistId
PATCH  /api/media/playlists/:playlistId
DELETE /api/media/playlists/:playlistId
POST   /api/media/playlists/:playlistId/items
DELETE /api/media/playlists/:playlistId/items/:mediaId
PATCH  /api/media/playlists/:playlistId/items/reorder
```

Only owners may modify playlists. Other users may read only `PUBLIC`
playlists; `PRIVATE` playlists return not found. Favorites and playlist items
accept only ACTIVE/PUBLIC media, including PREMIUM media without checking
playback entitlement. Limits are 100 playlists per user, 500 items per
playlist, name length 100, and description length 500. Reorder requires every
current media ID exactly once and runs in one database transaction.

### Upgrade for Playback Counters

Existing databases must run the P17 migration once:

```powershell
Get-Content -Raw media-core-service/database/migrations/004-add-playback-counters-to-media-items.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

The migration adds `play_count` and `last_played_at` to `media_items`. Fresh
databases already include these columns through `database/schema.sql`.

### Upgrade for Recommendation Interaction Sessions

Existing databases must run migration 006 once:

```powershell
Get-Content -Raw media-core-service/database/migrations/006-add-play-history-session-key.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

The migration adds a unique key over `user_id`, `media_item_id`, and
`session_id`. Recommendation interaction retries for the same playback session
therefore update one `play_history` row instead of multiplying events. Existing
rows with a null `session_id` remain valid. Fresh databases already contain
the key through `database/schema.sql`.

## Media Storage Abstraction

Upload, download, delete, and playback use a provider abstraction. Controllers
do not call filesystem or MinIO SDK APIs directly. Supported drivers are
`local` and `minio`.

Local files are stored under:

```txt
storage/uploads/audio/
storage/uploads/images/
```

Runtime files and the temporary upload directory are gitignored. Only folder
placeholders are committed. Generated names are used on disk; the original
client filename is stored as metadata.

Configuration:

```env
MEDIA_STORAGE_DRIVER=local
MEDIA_STORAGE_LOCAL_ROOT=storage/uploads
# Backward-compatible alias:
LOCAL_STORAGE_ROOT=storage/uploads
MINIO_ENDPOINT=localhost
MINIO_PORT=9000
MINIO_USE_SSL=false
MINIO_ACCESS_KEY=ksquare_minio_dev
MINIO_SECRET_KEY=ksquare_minio_dev_secret
MINIO_BUCKET=ksquare-media
MINIO_REGION=us-east-1
MAX_AUDIO_UPLOAD_MB=100
MAX_IMAGE_UPLOAD_MB=10
PUBLIC_MEDIA_BASE_URL=
```

Uploads are first written to a temporary service-owned file. Media Core
validates the file signature and computes SHA-256 instead of trusting the
client MIME type or filename. The provider receives a collision-resistant key
such as `audio/2026/06/<uuid>.mp3`. If metadata persistence fails after the
object write, Media Core attempts to remove the object.

Existing local rows remain compatible: `storage_path` is the fallback object
key and existing files are not moved. New MinIO rows use
`storage_type=OBJECT_STORAGE`, `storage_driver=minio`, and a relative
`object_key`; an absolute Windows path is never the canonical MinIO ID.

Apply migration 005 once to an existing database:

```powershell
Get-Content -Raw media-core-service/database/migrations/005-add-storage-driver-object-key.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

Fresh databases already contain these fields in `database/schema.sql`. Cloud
S3, CDN delivery, transcoding, and HLS are not implemented.

## Playback And Streaming

Playback endpoints:

```txt
GET /api/media/:id/playback
GET /api/media/:id/stream
GET /api/media/files/:fileId/stream
```

The playback endpoint returns media/file metadata, a relative `streamUrl`, and
access flags. Stream endpoints use provider readable streams and do not load
the complete file into memory. MinIO ranges use partial-object reads.

The uploader creates `AUDIO` and `COVER_IMAGE` records. Playback
selects any active non-cover file, so the stream implementation is compatible
with a future video file type, but video upload/transcoding is not added in
this batch.

Both stream routes support a single HTTP byte range:

- no `Range` header: `200 OK`
- valid `Range`: `206 Partial Content`
- invalid or unsatisfiable range: `416 Range Not Satisfiable`

Responses include `Accept-Ranges`, `Content-Type`, `Content-Length`, and
`Content-Range` for partial responses. Existing download routes remain
unchanged.

Playback access rules:

- media must be `ACTIVE` and `PUBLIC`
- `FREE` media is public
- `PREMIUM` media requires trusted gateway user context with `PREMIUM` or
  `ADMIN`, a `PREMIUM` role, or an active payment subscription
- missing premium authentication returns `401`
- an authenticated user without premium access receives `403`

Media core validates `AUTH_CONTEXT_HEADER_SECRET` before trusting forwarded
identity. For a normal authenticated user, it calls payment-service's
`/api/payment/users/me/entitlements` endpoint using the same trusted context.
Payment-service remains the subscription source of truth.

`ADMIN` and `PREMIUM` JWT roles are shortcuts and skip the network call. No
cross-service database write or automatic auth role mutation occurs. The same
USER token can gain playback immediately after its subscription becomes
active.

Configuration:

```env
PAYMENT_SERVICE_URL=http://localhost:4003
AUTH_CONTEXT_HEADER_SECRET=dev_gateway_internal_secret
ENTITLEMENT_CHECK_ENABLED=true
ENTITLEMENT_CHECK_TIMEOUT_MS=3000
```

Entitlement checks fail closed with `503` if payment-service is unavailable
or cannot be verified. FREE playback does not call payment-service.

Play count increments best-effort when streaming begins at byte zero, including
a full stream or a `bytes=0-...` request. Metadata requests and non-zero range
requests do not increment it. The recommendation interaction endpoint uses a
client-generated playback session ID to deduplicate user-history retries; the
global play counter remains an intentionally simple aggregate.

PowerShell smoke examples:

```powershell
Invoke-RestMethod "http://localhost:4000/api/media/$mediaId/playback" |
  ConvertTo-Json -Depth 10

curl.exe -D - -o NUL `
  "http://localhost:4000/api/media/$mediaId/stream"

curl.exe -D - -o NUL `
  -H "Range: bytes=0-1023" `
  "http://localhost:4000/api/media/$mediaId/stream"
```

For premium media:

```powershell
curl.exe -D - -o NUL `
  -H "Authorization: Bearer $accessToken" `
  -H "Range: bytes=0-1023" `
  "http://localhost:4000/api/media/$mediaId/stream"
```

## Recommendation Foundation

Authenticated recommendation routes:

```txt
GET  /api/media/recommendations?limit=20
POST /api/media/:id/interactions
```

The interaction body records playback lifecycle signals in the existing
`play_history` table:

```json
{
  "eventType": "PLAYBACK_PROGRESS",
  "sessionId": "player-session-7f46",
  "progressSeconds": 72,
  "durationSeconds": 180
}
```

Supported event types are `MEDIA_OPENED`, `PLAYBACK_STARTED`,
`PLAYBACK_PROGRESS`, and `PLAYBACK_COMPLETED`. The gateway-supplied
authenticated user ID is always used; a user ID in the body or query is
ignored. Reusing the same `sessionId` for the same user/media item updates
progress and completion monotonically. Interaction recording follows the same
FREE/PREMIUM access rules as playback.

Recommendations use at most 200 recent history rows and a bounded catalog
candidate pool. Personalized ranking uses recency-decayed completion/progress,
repeated consumption capped per media item, and matching artist, genre, and
media type. Results are deterministic with catalog date and media ID
tie-breakers. Items must be ACTIVE/PUBLIC and PREMIUM items are omitted unless
the user has a PREMIUM/ADMIN role or active payment entitlement.

Users without history receive `strategy: "COLD_START"` with the existing
recent catalog ordering. This foundation does not use machine learning,
collaborative filtering, fuzzy matching, personalization history outside Media
Core, or collaborative popularity scoring. Popularity is exposed separately.

Example:

```powershell
Invoke-RestMethod `
  -Uri "http://localhost:4000/api/media/recommendations?limit=10" `
  -Headers @{ Authorization = "Bearer $accessToken" } |
  ConvertTo-Json -Depth 10
```

## Popularity And Trending

Media Core materializes deterministic popularity snapshots from the existing
`play_history` table. It does not use synthetic counters, AI, or machine
learning.

```txt
GET /api/media/popular?limit=20&mediaType=AUDIO&genre=Pop
GET /api/media/trending?window=24h&limit=20&mediaType=AUDIO&genre=Pop
```

Supported windows are `24h`, `7d`, and `30d`. ACTIVE/PUBLIC rules remain
mandatory. With no snapshot, the response uses
`RECENT_CATALOG_FALLBACK` with score `0`; popularity is not fabricated.

`P28_V1` weights starts `1`, meaningful progress `2`, completion `4`, and
unique users `3`. Per-user/media contributions are capped at five sessions,
four meaningful events, and three completions. Trending adds deterministic
recency decay; popularity uses capped all-time engagement.

Apply migration 007 once to an existing database:

```powershell
Get-Content -Raw media-core-service/database/migrations/007-add-media-popularity-metrics.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root media_core_db
```

Run one refresh explicitly:

```powershell
cd media-core-service
npm run aggregate:popularity
```

```env
POPULARITY_AGGREGATION_ENABLED=false
POPULARITY_AGGREGATION_INTERVAL_MS=900000
POPULARITY_SEARCH_SYNC_BATCH_SIZE=100
```

Compose enables the scheduler. A MySQL advisory lock prevents overlapping
runs. Snapshot replacement is transactional and Search synchronization is
best-effort in bounded batches.

## Search Synchronization

Media create and update operations send the resulting media item to:

```txt
POST /api/search/index/media
```

Soft-delete sends:

```txt
DELETE /api/search/index/media/:mediaId
```

Configuration:

```env
SEARCH_SERVICE_URL=http://localhost:4004
SEARCH_SYNC_ENABLED=true
SEARCH_SYNC_TIMEOUT_MS=5000
SEARCH_INTERNAL_SECRET=dev_search_internal_secret
POPULARITY_SEARCH_SYNC_BATCH_SIZE=100
```

Synchronization is best-effort. A successful media database write is not
rolled back when search-service is disabled, unavailable, or times out.
Create/update/delete responses include:

```json
{
  "searchSync": {
    "status": "SYNCED",
    "warning": null
  }
}
```

Possible statuses are `SYNCED`, `SKIPPED`, and `FAILED`. Failures are logged
by media-core-service and returned as a warning while the media operation
still succeeds. Admin media updates include current artist, album, and genre
names in the derived search document. Non-public or non-active media is
removed from the search index.

## Admin Content Management

Admin routes are internal media-core APIs exposed through API Gateway. The
gateway requires a valid JWT containing the `ADMIN` role.

```txt
GET    /api/admin/media
POST   /api/admin/media
GET    /api/admin/media/:id
PUT    /api/admin/media/:id
DELETE /api/admin/media/:id
PATCH  /api/admin/media/:id/status
PATCH  /api/admin/media/:id/visibility
PATCH  /api/admin/media/:id/access-tier

GET/POST             /api/admin/artists
GET/PUT/DELETE       /api/admin/artists/:id
GET/POST             /api/admin/albums
GET/PUT/DELETE       /api/admin/albums/:id
GET/POST             /api/admin/genres
GET/PUT/DELETE       /api/admin/genres/:id
```

Media list filters are `q`, `status`, `visibility`, `mediaType`,
`accessTier`, `limit`, and `offset`. Artist and genre lists support `q`,
`limit`, and `offset`; album lists additionally support `artistId`.

Media create/update accepts `albumId`, `artistIds`, and `genreIds`. Relation
replacement is transactional. Artist credits use `PRIMARY` in this
foundation. The schema status values are `DRAFT`, `PROCESSING`, `ACTIVE`,
`DISABLED`, and `DELETED`; use `DISABLED` as the archive-like state.

Artists, albums, and genres do not have status columns, so their DELETE
operations use the schema's existing hard-delete behavior. Foreign keys
remove junction rows or set media album references to null. Related media is
then re-indexed.

Example:

```powershell
$headers = @{ Authorization = "Bearer $adminAccessToken" }

$artist = Invoke-RestMethod -Method Post `
  -Uri http://localhost:4000/api/admin/artists `
  -Headers $headers `
  -ContentType application/json `
  -Body '{"name":"Demo Artist","slug":"demo-artist"}'

$genre = Invoke-RestMethod -Method Post `
  -Uri http://localhost:4000/api/admin/genres `
  -Headers $headers `
  -ContentType application/json `
  -Body '{"name":"Pop","slug":"pop"}'

Invoke-RestMethod -Method Put `
  -Uri http://localhost:4000/api/admin/media/1 `
  -Headers $headers `
  -ContentType application/json `
  -Body "{`"artistIds`":[$($artist.data.artist.id)],`"genreIds`":[$($genre.data.genre.id)]}"
```

The existing `/api/media` public read routes are unchanged.

## AI Media Integration

`media-core-service` calls `ai-media-service`; it does not execute AI models.
It creates platform job metadata, stores the external AI task ID, route, status,
progress, and output paths, and creates lyrics/subtitle track metadata when the
AI response already contains completed output files.

The handoff and sync flow is:

1. Media core creates a local `PENDING` job with requested output formats.
2. A registered active audio file is selected by `mediaFileId`, or the default
   active audio file is used when the field is omitted.
3. It submits form fields `media_file_id`, `title`, `requested_outputs`, and
   `profile` to `POST /api/ai-media/lyrics/jobs`.
4. It stores the returned `task_id`, normalized status, route, progress,
   warning, and output paths.
5. A sync request reads `GET /api/ai-media/lyrics/jobs/{task_id}`.
6. When completed, sync also reads
   `GET /api/ai-media/lyrics/jobs/{task_id}/result`.
7. Output paths are idempotently mapped into media-core track metadata.

Local statuses are `PENDING`, `QUEUED`, `PROCESSING`, `COMPLETED`, `FAILED`,
and `CANCELLED`. Upstream `RUNNING`/`IN_PROGRESS`, `SUCCESS`, and `CANCELED`
values are normalized to this set.

The AI status and result contract includes:

```json
{
  "output_files": {
    "lrc": "outputs/<task_id>/result.lrc"
  },
  "artifacts_available": true,
  "output_status": "AVAILABLE",
  "output_warning": null
}
```

When AI orchestration completes without artifacts, `output_status` is
`NOT_GENERATED`. Media core stores `output_warning` in the local job's
`error_summary` but preserves the AI job status. No track metadata is created
until `output_files` contains actual paths.

The default AI API assumption comes from the existing AI service contract:

```env
AI_MEDIA_SERVICE_URL=http://localhost:8000
AI_MEDIA_TIMEOUT_MS=10000
AI_MEDIA_INTEGRATION_ENABLED=false
AI_MEDIA_INTERNAL_SECRET=change_me_ai_internal_secret
```

Media Core sends a trusted `mediaFileId`, not a filesystem path. The worker
retrieves the source through:

```text
GET /internal/media/files/:fileId/ai-source
```

The route requires `x-ai-media-secret` matching `AI_MEDIA_INTERNAL_SECRET` and
is not exposed by API Gateway or public-edge. It streams through the P24
storage provider, so local and private MinIO objects use the same handoff.
Client-supplied `audioPath` and `audioUrl` are rejected for platform jobs.

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Service status |
| `GET` | `/api/media` | Public active media list |
| `GET` | `/api/media/:id` | Public active media item |
| `POST` | `/api/media` | Create basic media metadata |
| `PUT` | `/api/media/:id` | Update basic media metadata |
| `DELETE` | `/api/media/:id` | Soft-delete media metadata |
| `POST` | `/api/media/:id/lyrics/generate` | Start an AI lyrics/subtitle job (gateway ADMIN) |
| `GET` | `/api/media/:id/ai-jobs` | List platform AI job metadata (gateway ADMIN) |
| `GET` | `/api/media/:id/ai-jobs/:jobId` | Read local job metadata without calling AI (gateway ADMIN) |
| `GET` | `/api/media/:id/ai-jobs/:jobId/sync` | Fetch AI status/result and update local metadata (gateway ADMIN) |
| `GET` | `/api/media/:id/ai-jobs/:jobId/outputs/:format` | Download a completed LRC/SRT/VTT/JSON artifact through Media Core (gateway ADMIN) |
| `GET` | `/api/media/:id/lyrics` | List active lyrics metadata |
| `GET` | `/api/media/:id/subtitles` | List active subtitle metadata |
| `POST` | `/api/media/:id/files` | Upload audio or cover image using the configured storage driver |
| `GET` | `/api/media/:id/files` | List active file metadata |
| `GET` | `/api/media/files/:fileId/download` | Download a managed storage object |
| `DELETE` | `/api/media/:id/files/:fileId` | Delete file metadata and the underlying object |

List filters include `type`, `q`, `limit`, and `offset`.
Writes and AI-job routes require trusted ADMIN context at both Gateway and
Media Core. File list/download use playback publication and entitlement
rules; trusted ADMIN context may manage private/draft files.

### Create Example

```bash
curl -X POST http://localhost:4000/api/media \
  -H "Authorization: Bearer $ADMIN_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"title\":\"K-Square Demo\",\"mediaType\":\"AUDIO\",\"visibility\":\"PUBLIC\",\"accessTier\":\"FREE\"}"
```

### List Example

```bash
curl "http://localhost:4002/api/media?type=AUDIO&q=demo&limit=20&offset=0"
```

### Update Example

```bash
curl -X PUT http://localhost:4002/api/media/1 \
  -H "Content-Type: application/json" \
  -d "{\"coverUrl\":\"https://example.com/covers/demo.jpg\"}"
```

### Delete Example

```bash
curl -X DELETE http://localhost:4002/api/media/1
```

### Search Sync Smoke Test

Run MySQL, search-service, media-core-service, and api-gateway. Create media
through the gateway:

```powershell
$stamp = Get-Date -Format "yyyyMMddHHmmss"
$media = @{
  title = "Search Sync Song $stamp"
  slug = "search-sync-song-$stamp"
  mediaType = "AUDIO"
  description = "Created to test automatic search sync"
  visibility = "PUBLIC"
  status = "ACTIVE"
  accessTier = "FREE"
} | ConvertTo-Json

$created = Invoke-RestMethod -Method Post `
  -Uri http://localhost:4000/api/media `
  -ContentType application/json `
  -Body $media

$mediaId = $created.data.mediaItem.id
$created.data.searchSync
```

The item should be searchable without manually calling the indexing endpoint:

```powershell
Invoke-RestMethod "http://localhost:4000/api/search?q=Search%20Sync" |
  ConvertTo-Json -Depth 10
```

Update the media item and search for its new title. Deleting the media item
soft-deletes the source record and removes its derived search document.

### Generate Lyrics Example

Using a registered local media file:

```bash
curl -X POST http://localhost:4002/api/media/1/lyrics/generate \
  -H "Content-Type: application/json" \
  -d "{\"mediaFileId\":1,\"sourcePreference\":\"quality\",\"outputFormats\":[\"lrc\",\"srt\",\"vtt\",\"json\"]}"
```

### Run Both Services Locally

Start `ai-media-service` from its directory:

```powershell
.\.venv\Scripts\python.exe -m uvicorn ai_lyric_system.api_server.main_api:app --reload --port 8000
```

In another terminal, start media core:

```powershell
cd media-core-service
npm start
```

The AI worker retrieves the selected source from Media Core's protected
internal stream. Clients do not submit local paths, and local or MinIO-backed
media use the same `mediaFileId` contract. Successful API artifacts are
expected under `ai-media-service/outputs/<task_id>/`.

### Read and Sync a Job

The generate response contains `data.mediaId`, `data.jobId`, `data.status`,
`data.provider`, `data.route`, and the backward-compatible `data.job` object.
If handoff fails after the local job is created, the error details include the
failed local `jobId`.

```bash
curl http://localhost:4002/api/media/1/ai-jobs/1
curl http://localhost:4002/api/media/1/ai-jobs/1/sync
```

Repeated sync is idempotent for output metadata. LRC paths map to
`lyrics_tracks`; SRT, VTT, and JSON paths map to `subtitle_tracks`. Records
store only metadata and paths with source `AI`, never full lyrics or subtitle
content.

Public lyrics/subtitle responses use camelCase metadata and do not return local
filesystem paths. `storageUrl` is present only when the stored reference is an
HTTP URL or an API path; `artifactAvailable` still indicates that metadata
exists for an internal artifact.

The default AI runtime may return `COMPLETED` with
`output_status=NOT_GENERATED` for `AI_ONLY` because real Whisper is disabled
and no timeline provider is configured. To verify real artifact generation
before the API runtime is fully wired, use the documented
`manual_lyrics_job_whisper_smoke.py` command in `ai-media-service`.

The current AI contract does not expose a cache-bypass option, so
`forceRegenerate: true` returns `409` rather than claiming regeneration.

The gateway requires `ADMIN` for generate, local AI job reads, and sync.
Lyrics/subtitle metadata reads remain public only for `ACTIVE`/`PUBLIC` media.

This foundation submits jobs through the existing
`POST /api/ai-media/lyrics/jobs` contract. Remote audio fetching, streaming,
authentication, automatic polling, and full artifact lifecycle management
remain out of scope.

## Upload Smoke Test

Create a media item. The current API field is `mediaType`, not `type`:

```powershell
$media = @{
  title = "Upload Test Song"
  slug = "upload-test-song"
  mediaType = "AUDIO"
  description = "Media upload smoke test"
  visibility = "PUBLIC"
  status = "ACTIVE"
  accessTier = "FREE"
} | ConvertTo-Json

$created = Invoke-RestMethod -Method Post `
  -Uri http://localhost:4000/api/media `
  -Headers $adminHeaders `
  -ContentType application/json `
  -Body $media

$mediaId = $created.data.mediaItem.id
```

Upload a real small MP3 file:

```powershell
$form = @{
  fileType = "AUDIO"
  file = Get-Item ".\tmp\test-audio.mp3"
}

$uploaded = Invoke-RestMethod -Method Post `
  -Uri "http://localhost:4000/api/media/$mediaId/files" `
  -Headers $adminHeaders `
  -Form $form

$uploaded | ConvertTo-Json -Depth 10
$fileId = $uploaded.data.file.id
```

PowerShell may label a text file with `.mp3` extension as
`application/octet-stream`. The upload endpoint validates the multipart MIME
type and will reject that fake file. Use a real small MP3 for this smoke test.

List and download:

```powershell
Invoke-RestMethod `
  -Uri "http://localhost:4000/api/media/$mediaId/files" `
  -Headers $adminHeaders |
  ConvertTo-Json -Depth 10

Invoke-WebRequest `
  -Uri "http://localhost:4000/api/media/files/$fileId/download" `
  -Headers $adminHeaders `
  -OutFile ".\tmp\downloaded-test-audio.mp3"
```

Delete the uploaded file:

```powershell
Invoke-RestMethod -Method Delete `
  -Uri "http://localhost:4000/api/media/$mediaId/files/$fileId" `
  -Headers $adminHeaders
```
