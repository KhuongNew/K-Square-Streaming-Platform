# Final System Readiness

## Verdict

K-Square is **ready with documented limitations** for a local self-hosted
backend contract freeze and final frontend implementation. It is not
production or 24/7 cloud ready.

| Area | Classification | Result |
| --- | --- | --- |
| Auth, catalog, storage, playback | Ready | Local Docker workflow validated |
| Search, recommendations, trending | Ready | Deterministic derived-data contracts |
| MOCK subscription entitlement | Ready | Ownership and premium access validated |
| Local RTX AI pipeline | Ready with limitation | Laptop and Windows worker must run |
| VNPay Sandbox | Blocked externally | Response code `70`; support contacted |
| Final frontend UX | Deferred | Backend contracts are ready for integration |

## Service Matrix

| Component | Host port | Ownership |
| --- | ---: | --- |
| API Gateway | 4000 | Public API, JWT, role guards, rate limits |
| Auth Service | 4001 | `auth_db` |
| Media Core | 4002 | `media_core_db`, catalog, files, playback |
| Payment Service | 4003 | `payment_db`, orders and subscriptions |
| Search Service | 4004 | `search_db`, derived lexical/fuzzy index |
| Frontend | 5173 | React/Vite foundation |
| MySQL | 3307 | Four service-owned schemas |
| Redis | 6379 | AI broker DB 0 and result/state DB 1 |
| MinIO | 9000/9001 | Private object storage and dev console |
| AI Media API | 8000 | Optional Docker profile API |
| Public edge | 8080 | Optional same-origin Nginx edge |

Gateway or public edge is the intended browser entry point. Database, Redis,
MinIO, and downstream host ports are development interfaces and must not be
forwarded through ngrok or an internet router.

## Startup Profiles

Core:

```powershell
docker compose up -d --build
```

Optional AI API:

```powershell
docker compose --profile ai up -d --build redis ai-media-service
```

Optional public edge:

```powershell
docker compose --profile public up -d --build
```

`minio-init` is a one-shot private-bucket initializer. `Exited (0)` is normal.

## Windows RTX Worker

The primary real-AI path is the Windows host worker:

```powershell
cd ai-media-service
.\.venv\Scripts\Activate.ps1
$env:CELERY_BROKER_URL = "redis://localhost:6379/0"
$env:CELERY_RESULT_BACKEND = "redis://localhost:6379/1"
$env:AI_DEVICE = "cuda"
$env:ENABLE_REAL_WHISPER = "true"
$env:WHISPER_MODEL = "medium"
celery -A ai_lyric_system.ai_worker.celery_app:celery_app worker --loglevel=info --pool=solo --concurrency=1
```

Validated configuration: RTX 4050 Laptop GPU, PyTorch `2.11.0+cu128`,
TorchAudio `2.11.0+cu128`, Whisper medium, Windows solo worker concurrency 1.
Docker API and Windows worker intentionally use separate SQLite files. Celery
execution specifications and Redis state form the cross-runtime contract.
Both use the host artifact directory configured by
`AI_MEDIA_OUTPUT_HOST_PATH`, default `./ai-media-service/outputs`.

## Security Boundaries

- Gateway removes spoofed identity and Search internal-secret headers.
- Media Core write/admin/AI routes independently require trusted ADMIN context.
- Payment user routes independently require trusted gateway user context.
- Search maintenance independently requires `SEARCH_INTERNAL_SECRET`.
- AI source acquisition requires `AI_MEDIA_INTERNAL_SECRET`.
- File list/download and streams enforce publication and entitlement rules.
- MinIO is private; browsers use Media Core and Gateway.
- AI artifacts are streamed through authenticated ADMIN routes.
- Media file links are same-origin relative URLs, so they work through the
  Gateway, public edge, and direct local service access.

Development values must match:

```text
auth JWT_SECRET == gateway JWT_ACCESS_SECRET
gateway AUTH_CONTEXT_HEADER_SECRET
  == media-core AUTH_CONTEXT_HEADER_SECRET
  == payment AUTH_CONTEXT_HEADER_SECRET
gateway SEARCH_INTERNAL_SECRET
  == media-core SEARCH_INTERNAL_SECRET
  == search SEARCH_INTERNAL_SECRET
media-core AI_MEDIA_INTERNAL_SECRET == AI API AI_MEDIA_INTERNAL_SECRET
```

## Database Readiness

Fresh schema validation:

- Auth: 5 tables.
- Media Core: 16 tables; migrations `001` through `007`.
- Payment: 6 tables; migration `001`.
- Search: 3 tables; migration `001`.

Media Core migration `006` deduplicates interaction retries by session.
Migration `007` adds popularity snapshots and aggregation indexes. Migrations
are append-only. No runtime query or foreign key crosses service databases.
Existing volumes require documented migrations; fresh volumes load current
`schema.sql` files once.

## Verified Capabilities

- Registration/login/profile, roles, JWT forwarding, ADMIN guards.
- Media administration and local/MinIO uploads with signature validation.
- Full and ranged playback with `206` and invalid-range `416`.
- FREE/PREMIUM entitlement enforcement.
- Exact, accent-insensitive and bounded fuzzy search.
- Deterministic recommendations with labeled cold start.
- Real-history popularity/trending snapshots and Search score sync.
- MOCK payment, subscription activation and current-user entitlements.
- Celery execution specification, Redis progress, retry/idempotency and
  JSON/SRT/VTT/LRC artifact metadata.
- Same-origin public edge without MinIO exposure.

Detailed contracts remain in [API_CONTRACTS.md](API_CONTRACTS.md) and
[DOCKER_DEVELOPMENT.md](DOCKER_DEVELOPMENT.md).

## Limitations And Blockers

- **BLOCKER external:** VNPay Sandbox returns code `70`. Local signing
  implementations have matched prior verification and support has been
  contacted. VNPay E2E is not passed.
- Runtime availability depends on the laptop, Docker Desktop, ngrok when
  public, and the Windows worker for real AI.
- Direct downstream host ports remain exposed for local development.
- Popularity uses scheduled snapshots, not real-time analytics.
- Model download/cache size remains a local operational concern.
- AI pytest disables its cache provider because that plugin can hang during
  process shutdown on the validated Windows environment; test semantics and
  the AI runtime are unchanged.
- If Gateway or `frontend-public` is recreated while Nginx remains running,
  restart `public-edge` so Nginx resolves the replacement container address.
- No cloud deployment, CDN, HLS, transcoding, Kafka, distributed tracing,
  collaborative filtering, production anti-fraud, or 24/7 availability.
- Final polished frontend, recommendation/trending surfaces, authenticated
  premium-download UX, and production checkout UX are deferred.

## Shutdown And Cleanup

Stop the Windows worker with `Ctrl+C`, then:

```powershell
docker compose --profile ai --profile public down
```

Do not run `docker compose down -v` unless intentionally deleting databases,
MinIO objects, Redis state, and uploads. Runtime `.env`, media, outputs, model
caches, SQLite files, logs, and virtual environments must remain untracked.

## Final Smoke Checklist

```powershell
Invoke-RestMethod http://localhost:4000/health
Invoke-RestMethod http://localhost:4000/api/auth/health
Invoke-RestMethod http://localhost:4000/api/media/health
Invoke-RestMethod http://localhost:4000/api/payment/health
Invoke-RestMethod http://localhost:4000/api/search/health
Invoke-RestMethod http://localhost:4000/api/media
Invoke-RestMethod "http://localhost:4000/api/search?q=demo"
Invoke-RestMethod http://localhost:4000/api/media/popular
Invoke-RestMethod "http://localhost:4000/api/media/trending?window=7d"
```

Also verify login, ADMIN denial/acceptance, one ranged stream, MOCK
subscription entitlement, internal endpoint rejection without secrets, and an
existing completed AI artifact download. VNPay success remains excluded until
the external code `70` blocker is resolved.

## P29 Validation Snapshot

- Media Core: 45 tests passed.
- Search Service: 16 tests passed.
- API Gateway: 7 tests passed.
- AI Media Service: 342 tests passed; no real model inference was run.
- Frontend: production Vite build passed.
- Auth and Payment: application imports and all JavaScript syntax checks
  passed; neither service currently defines a standard automated test script.
- Default, `ai`, and `public` Compose configurations validated.
- Changed Docker images for Media Core, Search, and Gateway built successfully.
- Temporary audit user, role, media, Search projection, order, transaction,
  callback, invoice, and subscription rows were removed.
