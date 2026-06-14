# API Gateway

`api-gateway` is the public backend entry point for K-Square Streaming
Platform. It applies shared HTTP middleware and forwards requests to the
service that owns the requested domain.

## Responsibility

The gateway currently owns:

- public health endpoints
- local frontend CORS policy
- request logging and basic security headers
- configurable API and auth rate limits
- auth-service, media-core-service, payment-service, and search-service proxy routing
- JWT verification and role guards for protected operations
- trusted authenticated user context forwarding to downstream services
- normalized JSON responses when a downstream service is unavailable

It does not own authentication data, media metadata, payment state, search
documents, AI processing, or other service business logic.

Full ownership authorization, request aggregation, production service
discovery, and distributed tracing are not implemented. `ai-media-service`
remains internal and is not proxied by the gateway. Search currently uses a
derived MySQL index, not Elasticsearch, Meilisearch, or OpenSearch.

## Local Setup

```bash
cd api-gateway
npm install
cp .env.example .env
npm run dev
```

The gateway listens on port `4000` by default and permits
`http://localhost:5173` by default.

## Proxy Routes

| Gateway path | Target |
| --- | --- |
| `/api/auth/*` | `AUTH_SERVICE_URL`, default `http://localhost:4001` |
| `/api/media/*` | `MEDIA_CORE_SERVICE_URL`, default `http://localhost:4002` |
| `/api/payment/*` | `PAYMENT_SERVICE_URL`, default `http://localhost:4003` |
| `/api/search/*` | `SEARCH_SERVICE_URL`, default `http://localhost:4004` |
| `/api/auth/health` | auth-service `/health` |
| `/api/media/health` | media-core-service `/health` |
| `/api/payment/health` | payment-service `/health` |
| `/api/search/health` | search-service `/health` |

Successful downstream response status, headers, and body are preserved.

Required downstream URL environment variables:

```env
AUTH_SERVICE_URL=http://localhost:4001
MEDIA_CORE_SERVICE_URL=http://localhost:4002
PAYMENT_SERVICE_URL=http://localhost:4003
SEARCH_SERVICE_URL=http://localhost:4004
JWT_ACCESS_SECRET=change-me
AUTH_CONTEXT_HEADER_SECRET=dev_gateway_internal_secret
SEARCH_INTERNAL_SECRET=dev_search_internal_secret
JSON_BODY_LIMIT=1mb
CORS_ORIGIN=http://localhost:5173
TRUST_PROXY_HOPS=0
RATE_LIMIT_WINDOW_MS=60000
RATE_LIMIT_MAX=300
AUTH_RATE_LIMIT_WINDOW_MS=60000
AUTH_RATE_LIMIT_MAX=20
PASSWORD_RESET_RATE_LIMIT_WINDOW_MS=60000
PASSWORD_RESET_RATE_LIMIT_MAX=10
```

The password recovery routes remain public through `/api/auth/*` and use the
dedicated per-IP limiter above. Auth Service separately enforces durable
per-account resend cooldown and OTP attempt limits.

`JWT_ACCESS_SECRET` must equal auth-service `JWT_SECRET`. The gateway verifies
the access token and forwards trusted `x-user-id`, `x-user-email`, and
`x-user-roles` values. Incoming values for these headers are removed before
proxying. The gateway also sends an internal context secret; browsers must
never set or receive that secret. Use the same
`AUTH_CONTEXT_HEADER_SECRET` in payment-service.

## Public And Protected Routes

Public browsing routes include:

```txt
GET /api/media
GET /api/media/:id
GET /api/media/:id/files
GET /api/media/files/:fileId/download
GET /api/media/:id/playback
GET /api/media/:id/stream
GET /api/media/files/:fileId/stream
GET /api/media/popular
GET /api/media/trending
GET /api/search/*
GET /api/payment/plans
POST /api/auth/register
POST /api/auth/login
POST /api/auth/refresh
```

Authenticated Media Core user routes:

```txt
GET  /api/media/recommendations
POST /api/media/:id/interactions
```

Both require a valid bearer token. The gateway strips spoofed identity headers,
forwards the verified user context and preserves the normal request ID/proxy
behavior. Clients cannot request recommendations or record history for another
user ID.

Popular and trending catalog routes are public through the normal Media Core
proxy. `POST /api/search/index/media/popularity` is ADMIN-protected when used
through the gateway; Media Core normally calls Search Service directly on the
internal network.

The gateway strips incoming `x-search-internal-secret` values and injects its
configured value only after ADMIN authorization. Media file list/download
routes use optional JWT context so PREMIUM entitlement and ADMIN catalog
access are preserved.

Media content-management routes require a valid access token with the
`ADMIN` role:

```txt
POST   /api/media
PUT    /api/media/:id
DELETE /api/media/:id
POST   /api/media/:id/files
DELETE /api/media/:id/files/:fileId
POST   /api/media/:id/lyrics/generate
GET    /api/media/:id/ai-jobs
GET    /api/media/:id/ai-jobs/:jobId
GET    /api/media/:id/ai-jobs/:jobId/sync
GET    /api/media/:id/ai-jobs/:jobId/outputs/:format
```

AI job reads are protected because they can contain internal orchestration
metadata, and sync mutates the local job/track projection. Public
`GET /api/media/:id/lyrics` and `GET /api/media/:id/subtitles` remain available
for active public media.

The admin catalog API is also proxied to media-core-service and requires
`ADMIN` for every method:

```txt
/api/admin/media/**
/api/admin/artists/**
/api/admin/albums/**
/api/admin/genres/**
```

These routes manage media metadata and artist/album/genre catalog records.
They do not change the public access rules for `/api/media` reads.

Playback routes use optional authentication. Requests without a bearer token
can stream `FREE` media. If a bearer token is present, the gateway verifies it
and forwards trusted identity to media-core-service. `PREMIUM` media accepts
an `ADMIN`/`PREMIUM` role shortcut or an active payment-service entitlement.

The media proxy streams response bodies directly and preserves byte range
request/response headers such as `Range`, `Accept-Ranges`, `Content-Range`,
`Content-Length`, and `Content-Type`. It does not buffer complete media files.

Protected payment routes:

```txt
POST /api/payment/orders
GET  /api/payment/orders/:id
POST /api/payment/orders/:id/mock-success
POST /api/payment/orders/:id/mock-fail
POST /api/payment/orders/:id/vnpay-url
GET  /api/payment/users/me/subscription
GET  /api/payment/users/me/entitlements
```

Order detail is owner-only. Search discovery and suggestions remain public,
while `POST /api/search/index/media` and
`DELETE /api/search/index/media/:mediaId` require `ADMIN` through the gateway.
The gateway forwards fuzzy search query parameters and additive response
metadata unchanged; fuzzy matching remains owned by search-service.

Payment plans, payment health, and VNPay return/IPN remain public. Missing
tokens return `401 UNAUTHORIZED`, invalid or expired tokens return
`401 INVALID_TOKEN`, and insufficient roles return `403 FORBIDDEN`.

All `/api/*` requests use the general rate limit except the three sensitive
auth routes, which use the stricter auth limit. A rejected request returns
`429 RATE_LIMITED`. Limits are process-local and intended as a basic
foundation; a shared store is required for horizontally scaled gateways.

`JSON_BODY_LIMIT` applies to JSON and URL-encoded bodies. Multipart media
uploads remain streamed through the media proxy and keep their service-owned
upload limits.

The optional Compose public edge sets `TRUST_PROXY_HOPS=1`. This lets Express
and `express-rate-limit` use the client address forwarded by the single Nginx
hop. Direct host-based development keeps the safer default of `0`.

## Run Services Together

Start each service in a separate terminal:

```powershell
cd auth-service
npm start
```

```powershell
cd media-core-service
npm start
```

```powershell
cd payment-service
npm start
```

```powershell
cd search-service
npm start
```

```powershell
cd api-gateway
npm start
```

MySQL must already be running and the auth, media, payment, and search schemas
must be imported for database-backed endpoints.

## Smoke Tests

Gateway health:

```powershell
Invoke-RestMethod http://localhost:4000/health
Invoke-RestMethod http://localhost:4000/api/gateway/health
```

Downstream health through the gateway:

```powershell
Invoke-RestMethod http://localhost:4000/api/auth/health
Invoke-RestMethod http://localhost:4000/api/media/health
Invoke-RestMethod http://localhost:4000/api/payment/health
Invoke-RestMethod http://localhost:4000/api/search/health
```

Media list through the gateway:

```powershell
Invoke-RestMethod http://localhost:4000/api/media
```

Media create without a token returns `401`:

```powershell
Invoke-RestMethod -Method Post `
  -Uri http://localhost:4000/api/media `
  -ContentType application/json `
  -Body '{"title":"Protected Media Test","slug":"protected-media-test","mediaType":"AUDIO"}'
```

To promote an existing development user, assign the seeded `ADMIN` role in
MySQL:

```powershell
$email = "admin@example.com"

docker compose exec -T mysql mysql -uroot -pksquare_dev_root auth_db `
  -e "INSERT IGNORE INTO user_roles (user_id, role_id) SELECT u.id, r.id FROM users u JOIN roles r ON r.name = 'ADMIN' WHERE u.email = '$email';"
```

Log in again after promotion so the new access token contains `ADMIN` in its
roles claim. Use that token for media write smoke tests. A normal `USER` token
receives `403 FORBIDDEN`.

Auth login example:

```powershell
Invoke-RestMethod -Method Post `
  -Uri http://localhost:4000/api/auth/login `
  -ContentType application/json `
  -Body '{"email":"user@example.com","password":"Password123"}'
```

Authenticated mock payment flow through the gateway:

```powershell
Invoke-RestMethod http://localhost:4000/api/payment/plans |
  ConvertTo-Json -Depth 10

$login = Invoke-RestMethod -Method Post `
  -Uri http://localhost:4000/api/auth/login `
  -ContentType application/json `
  -Body '{"email":"user@example.com","password":"Password123"}'

$headers = @{ Authorization = "Bearer $($login.data.accessToken)" }

$order = Invoke-RestMethod -Method Post `
  -Uri http://localhost:4000/api/payment/orders `
  -Headers $headers `
  -ContentType application/json `
  -Body '{"planCode":"PREMIUM_MONTHLY","provider":"MOCK"}'

Invoke-RestMethod -Method Post `
  -Uri "http://localhost:4000/api/payment/orders/$($order.data.order.id)/mock-success" `
  -Headers $headers |
  ConvertTo-Json -Depth 10

Invoke-RestMethod `
  -Uri http://localhost:4000/api/payment/users/me/subscription `
  -Headers $headers |
  ConvertTo-Json -Depth 10
```

The mock success/fail routes are development-only. They do not call VNPay or
MoMo.

Derived search flow through the gateway:

```powershell
$doc = @{
  mediaItemId = 1
  title = "K-Square Demo"
  slug = "k-square-demo"
  description = "Demo media item"
  artistNames = @("Demo Artist")
  albumName = "Demo Album"
  genreNames = @("Pop")
  mediaType = "AUDIO"
  visibility = "PUBLIC"
  status = "ACTIVE"
  accessTier = "FREE"
  coverUrl = $null
  popularityScore = 0
} | ConvertTo-Json

Invoke-RestMethod -Method Post `
  -Uri http://localhost:4000/api/search/index/media `
  -ContentType application/json `
  -Body $doc | ConvertTo-Json -Depth 10

Invoke-RestMethod "http://localhost:4000/api/search?q=demo" |
  ConvertTo-Json -Depth 10

Invoke-RestMethod "http://localhost:4000/api/search/suggestions?q=demo" |
  ConvertTo-Json -Depth 10
```

Search results remain derived data. `media-core-service` is the source of truth.

The service ports remain published for local development and debugging. The
gateway on port `4000` is the intended public entry point; deployed
environments should not expose downstream service ports directly.

If a target service is stopped, the gateway returns:

```json
{
  "error": {
    "code": "SERVICE_UNAVAILABLE",
    "message": "search-service is unavailable"
  }
}
```
