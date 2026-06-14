# Docker Development

The root Compose stack runs the K-Square core web platform:

- MySQL 8
- auth-service
- media-core-service
- payment-service
- search-service
- MinIO object storage
- api-gateway
- frontend

`ai-media-service` is excluded from the default core stack and available
through the optional `ai` profile. The existing local/manual AI workflow is
unchanged. Redis is in the same profile and is not started by the core-stack
command.

The optional `public` profile adds a same-origin Nginx edge on port `8080`.
It exposes only the frontend, gateway health, and gateway `/api/**` routes.
MySQL, Redis, and downstream service ports are not routed by this edge.

Start the AI API and Redis:

```powershell
docker compose --profile ai up --build ai-media-service redis
```

Redis uses host port `6379` by default. If another local project already uses
that port, select another host port without changing the internal AI URL:

```powershell
$env:REDIS_HOST_PORT = "6380"
docker compose --profile ai up -d ai-media-service redis
```

Start the entire core stack plus the AI profile:

```powershell
docker compose --profile ai up --build
```

## Start The Core Stack

From the repository root:

```powershell
docker compose up --build
```

Run it in the background:

```powershell
docker compose up -d --build
docker compose ps
```

Start only MySQL for the existing host-based development workflow:

```powershell
docker compose up -d mysql
```

## Ports

| Service | Host URL |
| --- | --- |
| API Gateway | `http://localhost:4000` |
| Auth Service | `http://localhost:4001` |
| Media Core Service | `http://localhost:4002` |
| Payment Service | `http://localhost:4003` |
| Search Service | `http://localhost:4004` |
| MinIO API | `http://localhost:9000` |
| MinIO Console | `http://localhost:9001` |
| Frontend | `http://localhost:5173` |
| Public demo edge | `http://localhost:8080` with profile `public` |
| AI Media Service | `http://localhost:8000` with profile `ai` |
| MySQL | `localhost:3307` |

Inside the Compose network, services use `mysql:3306` and gateway downstream
URLs use Compose service names. The frontend bundle deliberately uses
`http://localhost:4000` because API calls are made by the host browser, not by
the frontend container.

The separate `frontend-public` image uses `VITE_API_BASE_URL=/`. Existing
frontend API modules already request paths such as `/api/auth/login`, so this
produces same-origin requests without an accidental `/api/api/...` prefix.
The normal frontend service and local Vite workflow continue using
`http://localhost:4000`.

## Public Demo Edge

Start the core stack and public edge:

```powershell
docker compose --profile public up -d --build
```

Verify the local edge:

```powershell
Invoke-WebRequest http://localhost:8080 -UseBasicParsing
Invoke-RestMethod http://localhost:8080/health
Invoke-RestMethod http://localhost:8080/api/auth/health
Invoke-RestMethod http://localhost:8080/api/media/health
Invoke-RestMethod http://localhost:8080/api/payment/health
Invoke-RestMethod http://localhost:8080/api/search/health
```

If Docker Desktop's WSL IPv6 relay makes `localhost:8080` stall, use
`http://127.0.0.1:8080` for the same local checks.

The edge routes:

```txt
/          -> frontend-public:5173
/api/**    -> api-gateway:4000
/health    -> api-gateway:4000/health
```

Nginx forwards bearer authorization and byte ranges, disables proxy buffering
for API responses and multipart request buffering, and accepts request bodies
up to `110m`. Media-core still enforces its configured audio/image upload
limits. The gateway trusts one proxy hop in Compose so rate limiting uses the
forwarded client address. Host-based gateway development defaults to
`TRUST_PROXY_HOPS=0`.

### Manual ngrok Setup

Create a free ngrok account and copy the auto-assigned development domain from
the ngrok dashboard. Install ngrok and add the auth token locally; do not put
the token or generated ngrok configuration in this repository.

```powershell
ngrok config add-authtoken YOUR_NGROK_AUTH_TOKEN
ngrok http 8080
```

The terminal prints the assigned HTTPS forwarding URL. You can also inspect
the local ngrok dashboard at `http://localhost:4040`.

Verify the public edge after replacing the placeholder:

```powershell
Invoke-WebRequest "https://YOUR_ASSIGNED_DOMAIN/" -UseBasicParsing
Invoke-RestMethod "https://YOUR_ASSIGNED_DOMAIN/health"
Invoke-RestMethod "https://YOUR_ASSIGNED_DOMAIN/api/payment/health"
```

Use these values for VNPay Sandbox registration:

```txt
Website URL:
https://YOUR_ASSIGNED_DOMAIN/

Return URL:
https://YOUR_ASSIGNED_DOMAIN/api/payment/vnpay/return

IPN URL:
https://YOUR_ASSIGNED_DOMAIN/api/payment/vnpay/ipn
```

Set the local, ignored `.env` values before starting Compose:

```env
VNPAY_ENABLED=false
VNPAY_TMN_CODE=
VNPAY_HASH_SECRET=
VNPAY_RETURN_URL=https://YOUR_NGROK_DEV_DOMAIN/api/payment/vnpay/return
VNPAY_IPN_URL=https://YOUR_NGROK_DEV_DOMAIN/api/payment/vnpay/ipn
PUBLIC_FRONTEND_PAYMENT_RESULT_URL=https://YOUR_NGROK_DEV_DOMAIN/subscription
```

Keep `VNPAY_ENABLED=false` until Sandbox credentials are issued. The laptop,
Docker containers, and ngrok process must remain running; this tunnel is a
development demo endpoint, not 24/7 hosting. Credentials stay only in local
environment files.

Media core also uses the internal URL
`http://search-service:4004` for best-effort search synchronization. Compose
waits for search-service health before starting media-core-service. Search
sync failures do not roll back media metadata changes.

Media Core runs the P28 popularity scheduler in Compose:

```env
POPULARITY_AGGREGATION_ENABLED=true
POPULARITY_AGGREGATION_INTERVAL_MS=900000
POPULARITY_SEARCH_SYNC_BATCH_SIZE=100
```

It derives materialized snapshots from real `play_history`, uses a MySQL
advisory lock to prevent overlap, and sends authoritative popularity values to
Search Service in bounded batches.

## Media Storage

MinIO runs in the core stack with the persistent named volume
`k_square_minio_data`. The one-shot `minio-init` service creates the private
bucket idempotently. MinIO is not routed by `public-edge`; browsers continue
to upload and stream through Media Core and API Gateway.
`minio-init` reaching `Exited (0)` is the expected successful state.

Development configuration can be overridden in the local ignored `.env`:

```env
MEDIA_STORAGE_DRIVER=local
MINIO_ROOT_USER=ksquare_minio_dev
MINIO_ROOT_PASSWORD=ksquare_minio_dev_secret
MINIO_BUCKET=ksquare-media
MINIO_REGION=us-east-1
MINIO_API_HOST_PORT=9000
MINIO_CONSOLE_HOST_PORT=9001
```

The default driver remains `local`. To run Media Core against MinIO:

```powershell
$env:MEDIA_STORAGE_DRIVER = "minio"
docker compose up -d --build minio minio-init media-core-service api-gateway
```

Return to local storage:

```powershell
Remove-Item Env:MEDIA_STORAGE_DRIVER
docker compose up -d --build media-core-service api-gateway
```

Apply the metadata migration once for an existing database:

```powershell
Get-Content -Raw media-core-service/database/migrations/005-add-storage-driver-object-key.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

Existing local records continue using `storage_path`; no user file is moved or
deleted. Verify MinIO health and the private bucket:

```powershell
Invoke-RestMethod http://localhost:9000/minio/health/live
docker compose run --rm minio-init
docker compose run --rm --entrypoint /bin/sh minio-init -c `
  'mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null && mc ls "local/$MINIO_BUCKET"'
```

## Database Initialization

The MySQL container mounts the service-owned schema files directly:

```txt
auth-service/database/schema.sql
media-core-service/database/schema.sql
payment-service/database/schema.sql
search-service/database/schema.sql
```

They are loaded after `infra/mysql/init/00-create-databases.sql` and remain the
schema sources of truth. MySQL entrypoint scripts run only when the
`mysql_data` volume is new and empty. Existing volumes are not automatically
upgraded.

For a volume created before this core-stack setup, import any missing service
schemas without deleting existing data:

```powershell
Get-Content -Raw auth-service/database/schema.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root

Get-Content -Raw media-core-service/database/schema.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root

Get-Content -Raw payment-service/database/schema.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root

Get-Content -Raw search-service/database/schema.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

The schemas use `CREATE ... IF NOT EXISTS`, but service migration files must
still be applied separately when upgrading an older table definition.

Apply P28 to an existing Media Core database once:

```powershell
Get-Content -Raw media-core-service/database/migrations/007-add-media-popularity-metrics.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root media_core_db
```

Run an immediate refresh:

```powershell
docker compose run --rm media-core-service npm run aggregate:popularity
```

For an existing search database, apply the Batch P20 discovery indexes once:

```powershell
Get-Content -Raw search-service/database/migrations/001-add-search-discovery-indexes.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

To reset all Compose volumes and rerun fresh initialization:

```powershell
docker compose down -v
docker compose up --build
```

Warning: `docker compose down -v` permanently deletes local MySQL data and
uploaded media stored in the Compose upload volume.

## Development Secrets

Compose uses development-only values:

```txt
auth-service JWT_SECRET
  == api-gateway JWT_ACCESS_SECRET

api-gateway AUTH_CONTEXT_HEADER_SECRET
  == payment-service AUTH_CONTEXT_HEADER_SECRET
  == media-core-service AUTH_CONTEXT_HEADER_SECRET

api-gateway SEARCH_INTERNAL_SECRET
  == media-core-service SEARCH_INTERNAL_SECRET
  == search-service SEARCH_INTERNAL_SECRET
```

Do not reuse these values in a deployed environment. Secrets are not exposed
to the frontend. VNPay is disabled by default and no merchant credentials are
included.

## Gateway Protection

The API Gateway is the intended public backend entry point. Downstream ports
remain published only to keep local development and debugging convenient.
Production-style deployments should keep service ports private.

The frozen frontend-facing inventory and response conventions are maintained
in `docs/API_CONTRACTS.md`.

Public media reads, search, payment plans, and auth registration/login/refresh
remain available without a token. Media create, update, delete, upload,
file-delete, and lyrics-generation routes require an auth-service access token
with the `ADMIN` role. Existing protected payment routes require any valid
authenticated user token.

Compose provides development defaults for:

```env
CORS_ORIGIN=http://localhost:5173
JSON_BODY_LIMIT=1mb
RATE_LIMIT_WINDOW_MS=60000
RATE_LIMIT_MAX=300
AUTH_RATE_LIMIT_WINDOW_MS=60000
AUTH_RATE_LIMIT_MAX=20
PASSWORD_RESET_RATE_LIMIT_WINDOW_MS=60000
PASSWORD_RESET_RATE_LIMIT_MAX=10
```

The stricter auth limit applies to login, register, and refresh. Rate-limit
state is stored in the gateway process and is not shared across replicas.
Password recovery uses its own per-IP limit. Auth Service stores per-account
resend cooldown and OTP attempts durably in MySQL.

## Password Recovery SMTP

Password recovery email is disabled until the operator sets generic SMTP
credentials in the untracked root `.env`:

```env
SMTP_ENABLED=true
SMTP_HOST=smtp.example.test
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
SMTP_FROM_NAME=K-Square
SMTP_FROM_EMAIL=no-reply@example.test
PASSWORD_RESET_PEPPER=replace-with-a-long-random-secret
```

Apply the Auth migration to an existing volume without recreating it:

```powershell
Get-Content -Raw auth-service/database/migrations/001_password_reset_requests.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root auth_db
```

The frontend route `/forgot-password` contains all three steps. Automated tests
mock SMTP; manual email delivery remains pending operator credentials.

To give an existing development user the seeded `ADMIN` role:

```powershell
$email = "admin@example.com"

docker compose exec -T mysql mysql -uroot -pksquare_dev_root auth_db `
  -e "INSERT IGNORE INTO user_roles (user_id, role_id) SELECT u.id, r.id FROM users u JOIN roles r ON r.name = 'ADMIN' WHERE u.email = '$email';"
```

Log in again after changing roles because the JWT stores its role claims at
issue time.

The same ADMIN token can call the catalog management API through the gateway:

```powershell
$headers = @{ Authorization = "Bearer $adminAccessToken" }

Invoke-RestMethod `
  -Uri "http://localhost:4000/api/admin/media?status=ACTIVE" `
  -Headers $headers |
  ConvertTo-Json -Depth 10
```

Admin endpoints cover media, artists, albums, and genres under `/api/admin`.
Media relation updates and taxonomy changes trigger best-effort synchronization
to search-service. Public `/api/media` and `/api/search` reads remain
unchanged.

## Playback Streaming

Local uploaded audio can be streamed through API Gateway:

```powershell
curl.exe -D - -o NUL `
  "http://localhost:4000/api/media/$mediaId/stream"

curl.exe -D - -o NUL `
  -H "Range: bytes=0-1023" `
  "http://localhost:4000/api/media/$mediaId/stream"
```

The second request returns `206 Partial Content`. Playback metadata is
available at `/api/media/:id/playback`.

`FREE` media is public. `PREMIUM` media accepts a verified JWT containing
`PREMIUM`/`ADMIN`, or an active payment subscription for the authenticated
user. Media-core checks payment-service over the Compose network:

```env
PAYMENT_SERVICE_URL=http://payment-service:4003
ENTITLEMENT_CHECK_ENABLED=true
ENTITLEMENT_CHECK_TIMEOUT_MS=3000
```

Payment-service remains the entitlement source of truth. It never writes
directly to auth_db, and a USER JWT does not need to be refreshed after mock
or verified VNPay payment activates the subscription.

Existing MySQL volumes must apply:

```powershell
Get-Content -Raw media-core-service/database/migrations/004-add-playback-counters-to-media-items.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

The basic counter increments when a full stream or a range beginning at byte
zero starts. It is not deduplicated by playback session.

Both local and MinIO drivers preserve full streaming, `206 Partial Content`,
`Content-Range`, and `416 Range Not Satisfiable` behavior.

## Uploaded Media

Media uploads are stored in the named volume:

```txt
k_square_media_core_uploads
```

The data survives normal container rebuilds and `docker compose down`. It is
deleted by `docker compose down -v`.

MinIO objects persist separately in:

```txt
k_square_minio_data
```

## Health Checks

After the stack is healthy:

```powershell
Invoke-RestMethod http://localhost:4000/health
Invoke-RestMethod http://localhost:4000/api/auth/health
Invoke-RestMethod http://localhost:4000/api/media/health
Invoke-RestMethod http://localhost:4000/api/payment/health
Invoke-RestMethod http://localhost:4000/api/search/health
```

Open the frontend at:

```txt
http://localhost:5173
```

For container and health status:

```powershell
docker compose ps
docker compose logs api-gateway
```

## AI Integration

The default core stack sets `AI_MEDIA_INTEGRATION_ENABLED=false`, so media-core
does not require the optional AI container.

To enable media-core to call the AI service inside Compose, set overrides
before starting the profile:

```powershell
$env:AI_MEDIA_INTEGRATION_ENABLED = "true"
docker compose --profile ai up -d --build
```

Clear the shell overrides when returning to the default core-only workflow:

```powershell
Remove-Item Env:AI_MEDIA_INTEGRATION_ENABLED
```

Compose already configures `AI_MEDIA_SERVICE_URL=http://ai-media-service:8000`
and the matching internal AI secret. Media Core passes a `mediaFileId`; the
worker fetches audio through Media Core's private internal stream. This works
for both local and MinIO storage without exposing MinIO or host paths.

The AI health endpoint is:

```txt
http://localhost:8000/api/ai-media/health
```

Runtime input and cache data persist in named volumes:

```txt
k_square_ai_media_inputs
k_square_ai_media_cache
```

AI artifacts use a host bind mount so the Docker API and Windows Celery worker
read and write the same physical directory:

```env
AI_MEDIA_OUTPUT_HOST_PATH=./ai-media-service/outputs
```

Compose mounts that host directory at `/app/outputs`. The Windows worker uses
`AI_MEDIA_OUTPUT_DIR=outputs` while running from `ai-media-service`, so both
processes resolve the same files. Override `AI_MEDIA_OUTPUT_HOST_PATH` before
starting Compose only when a different host directory is required. Keep
`AI_MEDIA_OUTPUT_DIR=/app/outputs` inside the container.

The cache volume stores SQLite metadata and any models downloaded explicitly
at runtime. The Docker build installs Python packages but does not download
Whisper or Demucs model weights.

The image can still be large because the existing AI requirements include
PyTorch and Demucs dependencies even though real processing is disabled by
default.

The AI container remains CPU-safe and does not include NVIDIA runtime.
Asynchronous submission is enabled, but real Whisper and Demucs remain
disabled in the container. The primary RTX 4050 path is a host Windows worker:

```txt
celery -A ai_lyric_system.ai_worker.celery_app:celery_app worker --loglevel=info --pool=solo --concurrency=1
```

The host worker uses `redis://localhost:6379/0` and
`http://localhost:4002`. Containers use `redis://redis:6379/0` and
`http://media-core-service:4002`.

Do not bind-mount or otherwise share the AI SQLite file between Windows and
Docker. Celery dispatch includes a versioned execution specification. Redis is
the shared cross-runtime job state and duplicate-execution lock; each runtime
may keep its own SQLite metadata, and API polling mirrors Redis updates into
the API container's local record.
