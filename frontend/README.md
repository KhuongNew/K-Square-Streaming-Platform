# K-Square Frontend

React/Vite frontend for K-Square account, media catalog, derived search, AI
media metadata, and payment workflows. All backend requests go through
`api-gateway`; the browser does not call downstream services directly.

## Responsibilities

- Register, log in, inspect the current local session, and log out.
- Recover passwords at `/forgot-password` through one three-step page.
- Browse and filter public media records.
- View media details, AI processing jobs, lyrics metadata, and subtitle metadata.
- Upload, list, download, and delete local media files from media detail.
- Start and synchronize AI lyrics jobs using an active uploaded Media Core audio file.
- Browse plans, use authenticated MOCK or VNPay Sandbox checkout, and inspect
  the signed-in user's subscription.
- Search indexed media by title, artist, album, or genre.
- Keep an initial player state store for later playback work.

Password recovery calls API Gateway only. OTP, password, and reset token are
not written to `localStorage`; refreshing the page restarts the flow.

Production VNPay/MoMo checkout, advanced search/recommendations, production object
storage, streaming playback, route protection, and the final player UI are not
implemented. Access tokens and refresh tokens are stored in `localStorage` for
the current foundation; automatic refresh and stronger browser token storage
should be addressed in a later auth hardening batch.

## Setup

```powershell
cd frontend
Copy-Item .env.example .env
npm install
npm run dev
```

The app is available at `http://localhost:5173`.

## Environment

```env
VITE_API_BASE_URL=http://localhost:4000
```

`VITE_API_BASE_URL` must point to `api-gateway`, not directly to any downstream
service.

The optional Compose public-edge build uses:

```env
VITE_API_BASE_URL=/
```

Because API modules already call `/api/...`, this makes browser requests use
the same public origin without changing the normal localhost build.

## Required services

Start each service in a separate terminal after configuring its local `.env` file:

```powershell
cd auth-service
npm run dev
```

```powershell
cd media-core-service
npm run dev
```

```powershell
cd payment-service
npm run dev
```

```powershell
cd search-service
npm run dev
```

```powershell
cd api-gateway
npm run dev
```

Then start the frontend:

```powershell
cd frontend
npm run dev
```

Open `http://localhost:5173`, register or log in, browse `/media`, and open a media item.
The AI form submits the selected active uploaded file as `mediaFileId` through
API Gateway. One active audio file is selected automatically; multiple files
use a selector. Job status is polled through Media Core and completed artifacts
are downloaded through Media Core. The browser never submits filesystem paths
or calls `ai-media-service` directly.

For the mock payment flow:

1. Open `http://localhost:5173/plans`.
2. Select a plan and create a mock order.
3. Choose `Mock success`.
4. Open `http://localhost:5173/subscription`.

Payment checkout requires login. The shared Axios client attaches the
auth-service access token as `Authorization: Bearer <accessToken>`. Logged-out
users can browse plans but cannot start checkout or load subscription state;
the pages link them to `/login`. The frontend no longer sends a payment
`userId`.

For VNPay Sandbox checkout:

1. Open `http://localhost:5173/plans`.
2. Select `VNPay Sandbox`.
3. Choose a paid plan.
4. The frontend creates a `VNPAY` order through the gateway, requests its
   payment URL, and redirects the browser when the URL is available.
5. VNPay returns through the backend to `/subscription`, which displays the
   `orderId`, `status`, and provider result.

MOCK remains the default local provider. VNPay merchant credentials are not
configured in the repository and `VNPAY_ENABLED=false` is the normal local
default. In that state, the page displays a friendly configuration error and
does not redirect. Run `payment-service` on port `4003`, `api-gateway` on port
`4000`, and frontend on port `5173`. The browser calls only these gateway
routes:

```txt
POST /api/payment/orders
POST /api/payment/orders/:id/vnpay-url
POST /api/payment/orders/:id/mock-success
POST /api/payment/orders/:id/mock-fail
GET  /api/payment/users/me/subscription
```

These are protected gateway routes. The gateway derives user identity from
the JWT and payment-service verifies that MOCK/VNPay order actions belong to
that user. VNPay remains disabled until backend sandbox credentials are
configured; MOCK remains the default local flow.

For search, index at least one public, active media document through
`POST /api/search/index/media` on the gateway. Then open `/search`, enter a
keyword, or navigate directly to `/search?q=demo`. The frontend uses:

```txt
GET /api/search
GET /api/search/suggestions
```

These are gateway paths at `VITE_API_BASE_URL`; the browser does not call
search-service on port `4004` directly. Search data is a derived index and may
be empty until documents are indexed.

## Media File Upload

Open a media item at `/media/:id` to use the Media Files section. It supports:

- local audio and cover image upload
- file metadata listing
- downloads through the API gateway
- file deletion

The frontend calls only these gateway routes:

```txt
POST   /api/media/:id/files
GET    /api/media/:id/files
GET    /api/media/files/:fileId/download
DELETE /api/media/:id/files/:fileId
```

Run `media-core-service` on port `4002`, `api-gateway` on port `4000`, and the
frontend on port `5173`. Uploads use multipart fields `file` and `fileType`.
Use a real MP3/WAV/FLAC/AAC/OGG file or JPEG/PNG/WebP image. Renaming a text
file to `.mp3` does not provide a valid MIME type and should be rejected.

This is a local storage foundation, not a final upload workflow. S3,
Cloudinary, MinIO, CDN delivery, transcoding, HLS, and playback UI are not
implemented.

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Core workflow entry points |
| `/login` | Account login |
| `/register` | Account registration |
| `/media` | Public media catalog |
| `/media/:id` | Media and AI metadata detail |
| `/plans` | MOCK and VNPay Sandbox checkout foundation |
| `/subscription` | Payment return result and active subscription |
| `/search` | Derived media search and suggestions |

The payment UI is a development foundation. MOCK remains available without
external credentials. VNPay signing and callback verification are handled by
`payment-service`; the frontend never receives merchant secrets.

## Build

```powershell
npm run build
```
