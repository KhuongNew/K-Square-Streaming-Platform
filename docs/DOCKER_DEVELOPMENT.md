# Docker Development

The root Compose stack runs the K-Square core web platform:

- MySQL 8
- auth-service
- media-core-service
- payment-service
- search-service
- api-gateway
- frontend

`ai-media-service` is excluded from the default core stack and available
through the optional `ai` profile. The existing local/manual AI workflow is
unchanged. Redis is in the same profile and is not started by the core-stack
command.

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
| Frontend | `http://localhost:5173` |
| AI Media Service | `http://localhost:8000` with profile `ai` |
| MySQL | `localhost:3307` |

Inside the Compose network, services use `mysql:3306` and gateway downstream
URLs use Compose service names. The frontend bundle deliberately uses
`http://localhost:4000` because API calls are made by the host browser, not by
the frontend container.

Media core also uses the internal URL
`http://search-service:4004` for best-effort search synchronization. Compose
waits for search-service health before starting media-core-service. Search
sync failures do not roll back media metadata changes.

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
```

The stricter auth limit applies to login, register, and refresh. Rate-limit
state is stored in the gateway process and is not shared across replicas.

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

## Uploaded Media

Media uploads are stored in the named volume:

```txt
k_square_media_core_uploads
```

The data survives normal container rebuilds and `docker compose down`. It is
deleted by `docker compose down -v`.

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
and mounts `media_core_uploads` read-only at `/media-core-uploads` in the AI
container. Media core sends the translated shared path, not a host-only
Windows path. HTTP audio fetching is not part of the current AI contract.

The AI health endpoint is:

```txt
http://localhost:8000/api/ai-media/health
```

Runtime data persists in named volumes:

```txt
k_square_ai_media_inputs
k_square_ai_media_outputs
k_square_ai_media_cache
k_square_media_core_uploads (read-only in ai-media-service)
```

The cache volume stores SQLite metadata and any models downloaded explicitly
at runtime. The Docker build installs Python packages but does not download
Whisper or Demucs model weights.

The image can still be large because the existing AI requirements include
PyTorch and Demucs dependencies even though real processing is disabled by
default.

Safe profile defaults keep real Whisper, Demucs, and Celery async processing
disabled. The first profile is CPU-only and does not include NVIDIA runtime or
GPU configuration. GPU support and a dedicated Celery worker container are
deferred. The existing worker command remains available for later use:

```txt
celery -A ai_lyric_system.ai_worker.celery_app worker --loglevel=info --pool=solo
```
