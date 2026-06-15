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

Protected operations trust user context only when it was forwarded by
`api-gateway` with the configured internal context secret. The service does
not trust `userId` from a browser request body.

VNPay Sandbox PAY uses the pinned npm package `vnpay@2.5.0` for payment URL
signing and Return/IPN checksum verification. Local order, transaction,
subscription, entitlement, and callback idempotency checks remain owned by
this service. Real production credentials, refunds, and reconciliation jobs
are not implemented. `MOCK` endpoints remain available for local development.

Current external status: package-level signing and verification tests pass,
but a new Sandbox transaction must still confirm whether response code `70`
is resolved for the issued merchant configuration. A true VNPay end-to-end
success is not claimed until that manual check passes.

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

Existing P7 databases must run the VNPay callback migration once:

```powershell
Get-Content -Raw payment-service/database/migrations/001-add-vnpay-callback-type.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

Fresh databases should import the complete `database/schema.sql` instead.

## VNPay Sandbox Configuration

Copy `.env.example` to `.env`, enable VNPay, and add credentials issued for
your VNPay Sandbox merchant:

```env
VNPAY_ENABLED=true
VNPAY_TMN_CODE=
VNPAY_HASH_SECRET=
VNPAY_PAYMENT_URL=https://sandbox.vnpayment.vn/paymentv2/vpcpay.html
VNPAY_RETURN_URL=https://YOUR_NGROK_DEV_DOMAIN/api/payment/vnpay/return
VNPAY_IPN_URL=https://YOUR_NGROK_DEV_DOMAIN/api/payment/vnpay/ipn
VNPAY_LOCALE=vn
VNPAY_CURR_CODE=VND
VNPAY_ORDER_TYPE=other
VNPAY_EXPIRE_MINUTES=15
VNPAY_DEBUG_SIGNING=false
PUBLIC_FRONTEND_PAYMENT_RESULT_URL=https://YOUR_NGROK_DEV_DOMAIN/subscription
AUTH_CONTEXT_HEADER_SECRET=dev_gateway_internal_secret
ALLOW_DEV_USER_ID_LOOKUP=false
```

Do not commit merchant credentials. `VNPAY_RETURN_URL` is where the browser
returns after payment. It verifies the checksum, records the callback, and
redirects to the frontend result URL with `orderId`, `status`, and
`provider=VNPAY`.

`VNPAY_IPN_URL` is the server-to-server notification URL registered with
VNPay. It is not trusted unless its HMAC-SHA512 checksum, transaction
reference, amount, provider, and local order status all match. IPN is the
authoritative path that updates the order, transaction, and subscription.

VNPay cannot call `localhost` from its servers. The optional Compose `public`
profile exposes frontend and gateway through one local edge on port `8080`.
After configuring ngrok manually, run `ngrok http 8080` and replace
`YOUR_NGROK_DEV_DOMAIN` with the assigned HTTPS domain. Do not commit the ngrok
token, generated configuration, TMN code, or hash secret. Keep
`VNPAY_ENABLED=false` until Sandbox credentials are issued.

`VNPAY_DEBUG_SIGNING` is a local diagnostic switch and defaults to `false`.
When enabled, the service logs the TMN code, transaction reference, create
date, canonical String Data, generated hash, and payment endpoint. It never
logs `VNPAY_HASH_SECRET`. Disable it after collecting one transaction for
VNPay support.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Service health |
| `GET` | `/api/payment/plans` | Active plans |
| `POST` | `/api/payment/orders` | Create a pending order |
| `GET` | `/api/payment/orders/:id` | Authenticated owner-only order detail |
| `POST` | `/api/payment/orders/:id/mock-success` | Dev-only successful payment |
| `POST` | `/api/payment/orders/:id/mock-fail` | Dev-only failed payment |
| `POST` | `/api/payment/orders/:id/vnpay-url` | Generate signed VNPay Sandbox payment URL |
| `GET` | `/api/payment/vnpay/return` | Verify browser return and redirect to frontend |
| `GET` | `/api/payment/vnpay/ipn` | Verify and process VNPay server notification |
| `GET` | `/api/payment/users/me/subscription` | Authenticated user's active subscription or `null` |
| `GET` | `/api/payment/users/me/entitlements` | Current user's premium entitlement |
| `GET` | `/api/payment/users/:userId/subscription` | Optional local dev lookup |

Order creation, order detail, MOCK transitions, VNPay URL generation, and
current-user subscription require gateway-authenticated context. Order
creation ignores any body `userId`; the gateway token subject is authoritative.
Owner-only order operations return `403 FORBIDDEN` for another user's order.

The old user-ID subscription route is disabled by default. It is available
only outside production when `ALLOW_DEV_USER_ID_LOOKUP=true`. Normal frontend
traffic must use `/users/me/subscription`.

### Premium Entitlement

`payment-service` is the source of truth for subscription entitlement:

```txt
GET /api/payment/users/me/entitlements
```

The route requires trusted gateway/internal user context and never accepts a
user ID from the body or query. It returns:

```json
{
  "data": {
    "entitlements": {
      "premium": true,
      "planCode": "PREMIUM_MONTHLY",
      "subscriptionStatus": "ACTIVE",
      "currentPeriodEnd": "2026-07-13T00:00:00.000Z"
    }
  }
}
```

Premium is true only for a non-expired `ACTIVE` subscription whose plan code
is `PREMIUM_MONTHLY` or `PREMIUM_YEARLY`. No subscription returns stable null
metadata with `premium: false`.

Payment-service does not write into `auth_db`. Media playback queries this
entitlement through the service API, so a successful payment can grant access
without issuing a new JWT.

Local check through API Gateway:

```powershell
$headers = @{ Authorization = "Bearer $accessToken" }

Invoke-RestMethod `
  -Uri http://localhost:4000/api/payment/users/me/entitlements `
  -Headers $headers |
  ConvertTo-Json -Depth 10
```

Call it before and after mock-success to observe `premium` change from false
to true while continuing to use the same access token.

## VNPay Sandbox Flow

Create a VNPay order through the gateway:

```powershell
$order = @{
  planCode = "PREMIUM_MONTHLY"
  provider = "VNPAY"
} | ConvertTo-Json

$created = Invoke-RestMethod -Method Post `
  -Uri http://localhost:4000/api/payment/orders `
  -Headers $headers `
  -ContentType application/json `
  -Body $order

$orderId = $created.data.order.id
```

Generate a signed payment URL:

```powershell
$urlResponse = Invoke-RestMethod -Method Post `
  -Uri "http://localhost:4000/api/payment/orders/$orderId/vnpay-url" `
  -Headers $headers

$urlResponse | ConvertTo-Json -Depth 10
$urlResponse.data.paymentUrl
```

Open the returned URL in a browser and use current sandbox test information
from the official VNPay demo/documentation:

```txt
https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html
```

Do not treat sandbox card/account details as production payment data.

The package receives the database amount in VND and multiplies it by `100`
exactly once for the VNPay query. For example, `50000` VND becomes
`vnp_Amount=5000000`. The request uses API version `2.1.0`, HMAC-SHA512,
GMT+7 timestamps, and the local unique `order_code` as `vnp_TxnRef`.

### Manual Sandbox verification

Keep credentials only in the local root `.env`, then rebuild the payment path:

```powershell
docker compose up -d --build --force-recreate payment-service api-gateway
docker compose --profile public up -d public-edge
docker compose restart public-edge
```

Run the existing reserved-domain ngrok tunnel, create a new `VNPAY` order,
generate its payment URL, and open it. For one diagnostic transaction, set
`VNPAY_DEBUG_SIGNING=true`, recreate Payment Service, and retain the TMN code,
TxnRef, CreateDate, String Data, generated hash, and suitably redacted URL.
Never include the hash secret. If code `70` remains, send that matching
transaction dataset to VNPay support instead of changing encoding or secrets
by trial and error.

### Return and IPN Behavior

- Return callbacks never activate a subscription by themselves.
- Successful verified IPN marks the order `PAID`, updates provider transaction
  metadata, cancels the user's previous active subscription, and creates the
  order's subscription.
- Failed verified IPN marks a pending order and transaction `FAILED`.
- Repeated IPN calls lock the order and return `RspCode=02` after it has
  already been confirmed.
- The unique `subscriptions.source_order_id` constraint prevents duplicate
  subscription creation for the same order.
- Invalid checksum returns `RspCode=97`; missing order returns `01`; amount
  mismatch returns `04`.

## Mock Payment Flow

Create an order through the gateway with an auth-service access token:

```powershell
$order = Invoke-RestMethod `
  -Method Post `
  -Uri http://localhost:4000/api/payment/orders `
  -Headers $headers `
  -ContentType application/json `
  -Body '{"planCode":"PREMIUM_MONTHLY","provider":"MOCK"}'

$order.data
```

Complete it using the returned order ID:

```powershell
$orderId = $order.data.order.id
Invoke-RestMethod `
  -Method Post `
  -Uri "http://localhost:4000/api/payment/orders/$orderId/mock-success" `
  -Headers $headers
```

Read the resulting subscription:

```powershell
Invoke-RestMethod `
  -Uri http://localhost:4000/api/payment/users/me/subscription `
  -Headers $headers
```

Use `mock-fail` instead of `mock-success` to test a failed order. Mock
transitions lock the pending order and update the order, transaction, callback,
and subscription records in one database transaction. Repeating the same
successful or failed transition returns the existing final state.

Orders may still use `MOCK`, and mock transition endpoints reject non-MOCK
orders. `MOMO` remains a reserved provider value without a checkout
integration.
