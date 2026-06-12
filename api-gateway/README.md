# API Gateway

`api-gateway` is the public backend entry point for K-Square Streaming
Platform. It applies shared HTTP middleware and forwards requests to the
service that owns the requested domain.

## Responsibility

The gateway currently owns:

- public health endpoints
- local frontend CORS policy
- request logging and basic security headers
- auth-service, media-core-service, payment-service, and search-service proxy routing
- JWT verification for protected payment operations
- trusted authenticated user context forwarding to payment-service
- normalized JSON responses when a downstream service is unavailable

It does not own authentication data, media metadata, payment state, search
documents, AI processing, or other service business logic.

Full RBAC, rate limiting, request aggregation, production service discovery,
and distributed tracing are not implemented. `ai-media-service` remains
internal and is not proxied by the gateway. Search currently uses a derived
MySQL index, not Elasticsearch, Meilisearch, or OpenSearch.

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
```

`JWT_ACCESS_SECRET` must equal auth-service `JWT_SECRET`. The gateway verifies
the access token and forwards `x-user-id`, `x-user-email`, and `x-user-roles`.
It also sends an internal context secret; browsers must never set or receive
that secret. Use the same `AUTH_CONTEXT_HEADER_SECRET` in payment-service.

Protected payment routes:

```txt
POST /api/payment/orders
POST /api/payment/orders/:id/mock-success
POST /api/payment/orders/:id/mock-fail
POST /api/payment/orders/:id/vnpay-url
GET  /api/payment/users/me/subscription
```

Payment plans, payment health, VNPay return/IPN, auth, media, and search routes
remain public in this batch. Missing, expired, or invalid access tokens return
`401 UNAUTHORIZED`.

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

If a target service is stopped, the gateway returns:

```json
{
  "error": {
    "code": "SERVICE_UNAVAILABLE",
    "message": "search-service is unavailable"
  }
}
```
