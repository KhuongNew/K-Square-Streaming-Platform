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
```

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
GET /api/search?q=
GET /api/search/suggestions?q=
GET /api/search/media?q=
GET /api/search/playlists?q=
GET /api/search/lyrics?q=
```

## Internal AI Media API Currently Available

```txt
POST /api/ai-media/lyrics/plan
POST /api/ai-media/lyrics/jobs
GET  /api/ai-media/lyrics/jobs/{task_id}
GET  /api/ai-media/lyrics/jobs/{task_id}/result
GET  /api/ai-media/lyrics/jobs/{task_id}/outputs/{format}
```

`/api/transcribe` is legacy and unchanged.
