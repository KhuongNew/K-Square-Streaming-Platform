# Payment Service

`payment-service` owns payment plans, payment orders, provider transaction
metadata, callbacks, invoices, and subscription state for K-Square.

## Boundaries

This service owns:

- plan pricing and availability
- payment order and transaction lifecycle
- provider callback metadata
- subscription status and billing periods
- optional invoice records

It must not issue JWTs, store credentials, manage media, run AI processing, or
read another service's database. `user_id` values are logical references to
`auth-service`; there are no cross-database foreign keys.

Real VNPay and MoMo checkout, callback verification, auth middleware, and API
gateway routing are not implemented in this batch. `MOCK` endpoints are for
local development only.

## Local Setup

```powershell
cd payment-service
Copy-Item .env.example .env
npm install
npm run dev
```

The service listens on port `4003` by default.

## Database Setup

Start MySQL from the repository root:

```powershell
docker compose up -d mysql
```

Import the payment-owned schema:

```powershell
Get-Content -Raw payment-service/database/schema.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

The schema creates and seeds `FREE`, `PREMIUM_MONTHLY`, and
`PREMIUM_YEARLY`. Seed updates are idempotent by plan code.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Service health |
| `GET` | `/api/payment/plans` | Active plans |
| `POST` | `/api/payment/orders` | Create a pending order |
| `GET` | `/api/payment/orders/:id` | Order detail |
| `POST` | `/api/payment/orders/:id/mock-success` | Dev-only successful payment |
| `POST` | `/api/payment/orders/:id/mock-fail` | Dev-only failed payment |
| `GET` | `/api/payment/users/:userId/subscription` | Current active subscription or `null` |

## Mock Payment Flow

Create an order:

```powershell
$order = Invoke-RestMethod `
  -Method Post `
  -Uri http://localhost:4003/api/payment/orders `
  -ContentType application/json `
  -Body '{"userId":1,"planCode":"PREMIUM_MONTHLY","provider":"MOCK"}'

$order.data
```

Complete it using the returned order ID:

```powershell
$orderId = $order.data.order.id
Invoke-RestMethod `
  -Method Post `
  -Uri "http://localhost:4003/api/payment/orders/$orderId/mock-success"
```

Read the resulting subscription:

```powershell
Invoke-RestMethod `
  -Uri http://localhost:4003/api/payment/users/1/subscription
```

Use `mock-fail` instead of `mock-success` to test a failed order. Mock
transitions lock the pending order and update the order, transaction, callback,
and subscription records in one database transaction. Repeating the same
successful or failed transition returns the existing final state.

Orders may store `VNPAY` or `MOMO` as a future provider choice, but their
checkout information reports unavailable and mock transition endpoints reject
them. No provider URL, signature, secret, or unverified callback behavior is
simulated.
