# API Gateway

`api-gateway` is the public backend entry point for K-Square Streaming
Platform. It applies shared HTTP middleware and forwards requests to the
service that owns the requested domain.

## Responsibility

The gateway currently owns:

- public health endpoints
- local frontend CORS policy
- request logging and basic security headers
- auth-service and media-core-service proxy routing
- normalized JSON responses when a downstream service is unavailable

It does not own authentication data, media metadata, payments, search, AI
processing, or other service business logic.

JWT verification, authorization, rate limiting, request aggregation, payment
and search routes, production service discovery, and distributed tracing are
not implemented in this batch. `ai-media-service` remains internal and is not
proxied by the gateway.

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
| `/api/auth/health` | auth-service `/health` |
| `/api/media/health` | media-core-service `/health` |

Successful downstream response status, headers, and body are preserved.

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
cd api-gateway
npm start
```

MySQL must already be running and the auth/media schemas must be imported for
database-backed endpoints.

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

If a target service is stopped, the gateway returns:

```json
{
  "error": {
    "code": "SERVICE_UNAVAILABLE",
    "message": "auth-service is unavailable"
  }
}
```
