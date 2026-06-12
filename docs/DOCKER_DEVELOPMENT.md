# Docker Development

The root Compose stack runs the K-Square core web platform:

- MySQL 8
- auth-service
- media-core-service
- payment-service
- search-service
- api-gateway
- frontend

`ai-media-service` is intentionally excluded. Its Python, FFmpeg,
Whisper/Demucs, model, and optional GPU requirements will be handled by a
separate optional Docker profile later. The existing local/manual AI workflow
is unchanged. The pre-existing Redis container is retained under the `ai`
profile and is not started by the core-stack command.

To start that Redis container separately:

```powershell
docker compose --profile ai up -d redis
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

Compose sets `AI_MEDIA_INTEGRATION_ENABLED=false` for media-core-service.
AI endpoints therefore return the existing disabled-service response. Run
`ai-media-service` manually and use the host-based media-core workflow when
testing AI integration until the optional AI Docker profile is implemented.
