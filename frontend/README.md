# K-Square Frontend

React/Vite frontend for K-Square account, media catalog, and AI media metadata workflows.
All backend requests go through `api-gateway`; the browser does not call downstream
services directly.

## Responsibilities

- Register, log in, inspect the current local session, and log out.
- Browse and filter public media records.
- View media details, AI processing jobs, lyrics metadata, and subtitle metadata.
- Start and synchronize development AI lyrics jobs using a filesystem `audioPath`.
- Keep an initial player state store for later playback work.

Payment, search, media upload, streaming playback, route protection, and the final player UI
are not implemented in this batch. Access tokens and refresh tokens are stored in
`localStorage` for the current foundation; automatic refresh and stronger browser token
storage should be addressed in a later auth hardening batch.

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

`VITE_API_BASE_URL` must point to `api-gateway`, not to `auth-service` or
`media-core-service`.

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

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Core workflow entry points |
| `/login` | Account login |
| `/register` | Account registration |
| `/media` | Public media catalog |
| `/media/:id` | Media and AI metadata detail |

## Build

```powershell
npm run build
```
