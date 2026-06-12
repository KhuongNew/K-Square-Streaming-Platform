# K-Square Frontend

React/Vite frontend for K-Square account, media catalog, derived search, AI
media metadata, and mock payment workflows. All backend requests go through
`api-gateway`; the browser does not call downstream services directly.

## Responsibilities

- Register, log in, inspect the current local session, and log out.
- Browse and filter public media records.
- View media details, AI processing jobs, lyrics metadata, and subtitle metadata.
- Upload, list, download, and delete local media files from media detail.
- Start and synchronize development AI lyrics jobs using a filesystem `audioPath`.
- Browse plans, create mock payment orders, and inspect active subscriptions.
- Search indexed media by title, artist, album, or genre.
- Keep an initial player state store for later playback work.

Real VNPay/MoMo checkout, advanced search/recommendations, production object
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
The AI form is development-only. Its `audioPath` must be a filesystem path visible to
`ai-media-service`; HTTP upload and download are not implemented.

For the mock payment flow:

1. Open `http://localhost:5173/plans`.
2. Select a plan and create a mock order.
3. Choose `Mock success`.
4. Open `http://localhost:5173/subscription`.

Authenticated users use their auth user ID. Without a login, both payment pages
show a clearly labeled development fallback user ID, defaulting to `1`.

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
| `/plans` | Plans and mock payment order flow |
| `/subscription` | Current active subscription |
| `/search` | Derived media search and suggestions |

The payment UI is a development foundation only. It always creates `MOCK`
orders and does not redirect to or sign requests for VNPay or MoMo.

## Build

```powershell
npm run build
```
