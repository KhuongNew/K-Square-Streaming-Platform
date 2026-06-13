# API Contracts Draft

This document captures initial endpoint groups. Contracts are draft-level and can be refined when each service is implemented.

## Frontend/Gateway-Facing APIs

### Auth

```txt
POST /api/auth/register
POST /api/auth/login
POST /api/auth/refresh
GET  /api/auth/me
POST /api/auth/logout
```

Auth responses expose safe user fields and roles only. They must never expose
`password_hash`, stored refresh-token hashes, or password-reset-token hashes.
`payment-service` remains the source of truth for subscriptions even if auth
tokens temporarily carry a `PREMIUM` role during the MVP.

Playback foundation:

```txt
GET /api/media/:id/playback
GET /api/media/:id/stream
GET /api/media/files/:fileId/stream
```

Stream endpoints support HTTP byte ranges. `FREE` media is public. `PREMIUM`
media accepts verified JWT `PREMIUM`/`ADMIN` roles or an active subscription
entitlement from payment-service.

```txt
GET /api/payment/users/me/entitlements
```

The entitlement route uses authenticated current-user context and returns
`premium`, `planCode`, `subscriptionStatus`, and `currentPeriodEnd`.
Payment-service is the source of truth; it does not write roles into auth_db.

### Media

```txt
GET    /api/media
GET    /api/media/{id}
POST   /api/media
PUT    /api/media/{id}
DELETE /api/media/{id}

GET    /api/media/{id}/lyrics
GET    /api/media/{id}/subtitles
POST   /api/media/{id}/lyrics/generate
GET    /api/media/{id}/ai-jobs
GET    /api/media/{id}/ai-jobs/{job_id}
GET    /api/media/{id}/ai-jobs/{job_id}/sync
```

The gateway requires `ADMIN` for generate/job/sync routes. Lyrics and subtitle
metadata remain public only for active public media. Media-core normalizes AI
job states to `PENDING`, `QUEUED`, `PROCESSING`, `COMPLETED`, `FAILED`, or
`CANCELLED`. A completed job may have `output_status=NOT_GENERATED`; this is a
controlled no-artifact result, not a fabricated output.

### Playlist

```txt
GET    /api/playlists
POST   /api/playlists
GET    /api/playlists/{id}
POST   /api/playlists/{id}/items
DELETE /api/playlists/{id}/items/{item_id}
```

### Payment

```txt
POST /api/payment/create-order
GET  /api/payment/vnpay/return
POST /api/payment/vnpay/ipn
GET  /api/payment/subscription/me
GET  /api/payment/history
```

### Search

```txt
GET /api/search?q=&mediaType=&accessTier=&artist=&album=&genre=&sort=&limit=&offset=
GET /api/search/suggestions?q=&limit=
GET /api/search/media?q=
GET /api/search/playlists?q=
GET /api/search/lyrics?q=
```

Search responses are projections of source data. Search indexes do not own
media, playlist, user, payment, lyrics, or subtitle records.

Public search returns only `ACTIVE` and `PUBLIC` documents. Supported sort
values are `relevance`, `popular`, and `newest`. Pagination includes `limit`,
`offset`, `count`, `total`, and `hasMore`. Suggestions may return `MEDIA`,
`ARTIST`, `ALBUM`, or `GENRE` suggestion types. MySQL ranking does not provide
typo correction, transliteration, or personalization.

## Internal AI Media API Currently Available

```txt
POST /api/ai-media/lyrics/plan
POST /api/ai-media/lyrics/jobs
GET  /api/ai-media/lyrics/jobs/{task_id}
GET  /api/ai-media/lyrics/jobs/{task_id}/result
GET  /api/ai-media/lyrics/jobs/{task_id}/outputs/{format}
```

`/api/transcribe` is legacy and unchanged.
