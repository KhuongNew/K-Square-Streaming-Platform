# API Contracts

This document freezes the implemented backend contract for the frontend phase.
Minor compatible bug fixes may still be made. The API Gateway at
`http://localhost:4000` is the intended public entry point; direct service
ports remain exposed for local development only.

## Common Shapes

Successful JSON endpoints use a top-level `data` envelope. Errors use:

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable message"
  }
}
```

Authorization levels:

- **Public**: no token.
- **USER**: `Authorization: Bearer <accessToken>`.
- **ADMIN**: valid token containing the `ADMIN` role.
- **Optional auth**: FREE playback is public; a valid token supplies context
  for PREMIUM checks.

The gateway strips incoming identity headers and forwards verified user
context to downstream services.

## Health

Public health routes:

```txt
GET /health
GET /api/gateway/health
GET /api/auth/health
GET /api/media/health
GET /api/payment/health
GET /api/search/health
```

## Auth

| Auth | Method | Route | Main request fields |
| --- | --- | --- | --- |
| Public | `POST` | `/api/auth/register` | `email`, `password`, `displayName` |
| Public | `POST` | `/api/auth/login` | `email`, `password` |
| Public | `POST` | `/api/auth/refresh` | `refreshToken` |
| Public | `POST` | `/api/auth/forgot-password` | `email` |
| Public | `POST` | `/api/auth/verify-reset-otp` | `email`, six-digit `otp` |
| Public | `POST` | `/api/auth/reset-password` | `resetToken`, `newPassword` |
| USER | `GET` | `/api/auth/me` | none |
| Public | `POST` | `/api/auth/logout` | `refreshToken` |

Auth responses expose safe user fields and roles only. Password hashes and
stored token hashes are never returned.

Password recovery never reveals whether an email exists. OTP and reset-token
lifetimes default to 600 seconds. Reset tokens are opaque, one-time values.
Successful reset revokes all refresh tokens and does not log the user in.

## Public Media

| Auth | Method | Route | Notes |
| --- | --- | --- | --- |
| Public | `GET` | `/api/media` | `type`, `q`, `limit`, `offset` |
| Public | `GET` | `/api/media/:id` | ACTIVE/PUBLIC media |
| Optional auth | `GET` | `/api/media/:id/files` | public/free, entitled premium, or ADMIN |
| Optional auth | `GET` | `/api/media/files/:fileId/download` | same access policy as playback |
| Public | `GET` | `/api/media/:id/lyrics` | ACTIVE/PUBLIC media |
| Public | `GET` | `/api/media/:id/subtitles` | ACTIVE/PUBLIC media |
| Public | `GET` | `/api/media/popular` | `limit`, `mediaType`, `genre` |
| Public | `GET` | `/api/media/trending` | `window`, `limit`, `mediaType`, `genre` |

## Playback

Optional-auth routes:

```txt
GET /api/media/:id/playback
GET /api/media/:id/stream
GET /api/media/files/:fileId/stream
```

FREE ACTIVE/PUBLIC media is playable without a token. PREMIUM media permits an
`ADMIN`/`PREMIUM` role or an active payment entitlement. Stream routes support
byte ranges: valid ranges return `206`; invalid ranges return `416
INVALID_RANGE`.

## User Library

| Auth | Method | Route | Notes |
| --- | --- | --- | --- |
| USER | `POST` | `/api/media/:mediaId/favorite` | idempotent |
| USER | `DELETE` | `/api/media/:mediaId/favorite` | idempotent |
| USER | `GET` | `/api/media/favorites` | `page`, `limit`, optional `mediaType` |
| USER | `GET` | `/api/media/favorites/ids` | current user's media IDs |
| USER | `POST` | `/api/media/playlists` | name, description, visibility |
| USER | `GET` | `/api/media/playlists/me` | current user's playlists |
| Optional auth | `GET` | `/api/media/playlists/:playlistId` | owner or PUBLIC |
| USER | `PATCH` | `/api/media/playlists/:playlistId` | owner only |
| USER | `DELETE` | `/api/media/playlists/:playlistId` | owner only |
| USER | `POST` | `/api/media/playlists/:playlistId/items` | owner only |
| USER | `DELETE` | `/api/media/playlists/:playlistId/items/:mediaId` | owner only |
| USER | `PATCH` | `/api/media/playlists/:playlistId/items/reorder` | exact item set |

Identity always comes from verified Gateway context. Private playlists are not
revealed to other users. Only ACTIVE/PUBLIC media can be saved; PREMIUM media
may be saved without entitlement, while playback authorization remains
unchanged. Limits are 50 per page, 100 playlists per user, and 500 items per
playlist.

## Recommendations

| Auth | Method | Route | Main request fields |
| --- | --- | --- | --- |
| Optional auth | `GET` | `/api/media/recommendations` | `limit` (default 20, max 50), `mood` (`ENERGETIC\|HAPPY_CHILL\|SAD_BALLAD\|FOCUS_ACOUSTIC`), `seedMediaId`, `prompt` |
| USER | `POST` | `/api/media/:id/interactions` | `eventType`, `sessionId`, optional progress/duration |
| USER | `POST` | `/api/media/:id/recommendation-feedback` | `feedback_type` (`LIKE\|DISLIKE`), optional `mood_context`, `prompt_text`, `strategy_used` |

Interaction event types are `MEDIA_OPENED`, `PLAYBACK_STARTED`,
`PLAYBACK_PROGRESS`, and `PLAYBACK_COMPLETED`. The authenticated user comes
only from the verified JWT context forwarded by the gateway. A repeated
request with the same user, media, and session updates the existing history
row. The media item must also satisfy the current playback entitlement rules.

When proactive query params (`mood`, `seedMediaId`, `prompt`) are passed, Media Core
delegates Euclidean kNN ranking to `ai-media-service` (`POST /internal/ai/mood/recommend-knn`,
with automatic 1-time `.sav` `LONGBLOB` reload on `409 MODEL_NOT_LOADED`) and returns
`strategy: "AI_PROACTIVE_KNN"` with `mood_label`, `mood_confidence`, `similarity_score`,
and `explanation`. Otherwise authenticated users with play history receive
`strategy: "PERSONALIZED"`. Guests, cold-start users, unmatched prompts/low-confidence
seeds (`< 0.60`), or AI service unavailability fall back to Knowledge Override
strategies (`KNOWLEDGE_OVERRIDE_COLD_START`, `KNOWLEDGE_OVERRIDE_LOW_CONFIDENCE`,
`KNOWLEDGE_OVERRIDE_SERVICE_FALLBACK`).

`POST /api/media/:id/recommendation-feedback` records `(context -> action -> outcome)`
telemetry in `recommendation_feedback` and marks `is_poison_suspect = 1` on
`FLIP_SPAM` (`< 2s`), `COOLDOWN_60S` (`< 60s`), or `BURST_RATE` (`>= 15/min`).

Recommendation response:

```json
{
  "data": {
    "strategy": "AI_PROACTIVE_KNN",
    "targetMood": "SAD_BALLAD",
    "overrideReason": null,
    "items": [
      {
        "id": 42,
        "title": "Example",
        "media_type": "AUDIO",
        "mood_label": "SAD_BALLAD",
        "mood_confidence": 0.9125,
        "mood_model_version": "mood-svm-v1",
        "access_tier": "FREE",
        "artists": [{ "id": 3, "name": "Artist" }],
        "genres": [{ "id": 5, "name": "Pop" }],
        "recommendationScore": 87.5,
        "similarity_score": 87.5,
        "explanation": "Phù hợp tâm trạng SAD_BALLAD (độ tin cậy 91%)",
        "reasons": ["MOOD_SAD_BALLAD", "KNN_EUCLIDEAN_SIMILARITY"]
      }
    ],
    "pagination": {
      "limit": 20,
      "count": 1
    }
  }
}
```

## Popularity And Trending

Media Core owns deterministic aggregation over real `play_history` rows:

```txt
GET /api/media/popular?limit=20&mediaType=AUDIO&genre=Pop
GET /api/media/trending?window=7d&limit=20&mediaType=AUDIO&genre=Pop
```

`limit` defaults to 20 and is capped at 50. Trending windows are `24h`, `7d`,
and `30d`. Items add `rank`, `score`, `metricType`, `strategy`,
`calculatedAt`, and a high-level reason with bounded engagement counters.
Only ACTIVE/PUBLIC media is returned.

When no snapshot exists, `strategy` is `RECENT_CATALOG_FALLBACK`, score is
zero, and no popularity is invented. A last valid snapshot remains usable with
its calculation timestamp if a later scheduled refresh fails. P28 weights
starts, meaningful progress, completions, and unique users, applies
per-user/media caps, and adds recency decay for trending. This is rule-based
aggregation, not AI or machine learning.

## Admin Content

All routes below require `ADMIN`:

```txt
GET    /api/admin/media
POST   /api/admin/media
GET    /api/admin/media/:id
PUT    /api/admin/media/:id
DELETE /api/admin/media/:id
PATCH  /api/admin/media/:id/status
PATCH  /api/admin/media/:id/visibility
PATCH  /api/admin/media/:id/access-tier

GET/POST       /api/admin/artists
GET/PUT/DELETE /api/admin/artists/:id
GET/POST       /api/admin/albums
GET/PUT/DELETE /api/admin/albums/:id
GET/POST       /api/admin/genres
GET/PUT/DELETE /api/admin/genres/:id
```

Admin media list supports `q`, `status`, `visibility`, `mediaType`,
`accessTier`, `limit`, and `offset`. Create/update supports core media fields
and optional `artistIds`, `genreIds`, and `albumId`.

Legacy-compatible media writes are also ADMIN-only:

```txt
POST   /api/media
PUT    /api/media/:id
DELETE /api/media/:id
POST   /api/media/:id/files
DELETE /api/media/:id/files/:fileId
```

Uploads use multipart fields `file` and `fileType` (`AUDIO` or
`COVER_IMAGE`). Media changes synchronize the derived search index on a
best-effort basis.

Media Core independently validates trusted gateway context for write/admin
routes. Calling port `4002` directly without matching context returns `401`;
a trusted non-ADMIN context returns `403`.

## Admin AI Mood Models

All routes below require `ADMIN`:

```txt
GET  /api/admin/ai-models
POST /api/admin/ai-models/upload          (multipart: model_file .sav <= 25MB, version, algorithm_name, accuracy, feature_schema_json)
POST /api/admin/ai-models/:id/activate    (pushes LONGBLOB to ai-media-service RAM, then marks is_active = 1)
GET  /api/admin/ai-models/segment-stats   (LIKE/DISLIKE & catalog counts by 4 mood segments)
GET  /api/admin/ai-models/feedback-export (?format=csv|json, filters is_poison_suspect = 0, anonymizes user_id as one-way user_hash)
POST /api/admin/ai-models/maintenance     (cleans orphan temp files, calls AI cleanup, runs ANALYZE TABLE)
POST /api/admin/media/:id/analyze-mood    (re-runs mood inference on primary AUDIO file)
```

Smart Mood runtime notes:
- `GET /api/admin/media/:id` includes `audio_features_json` (53-dim normalized `[0, 1]` vector) alongside mood metadata for `AdminMediaForm`.
- `POST /internal/ai/mood/recommend-knn` uses a fast fallback timeout (`AI_MOOD_KNN_TIMEOUT_MS`, default `1500` ms) while `.mp3` inference and `.sav` loading use `AI_MOOD_PREDICT_TIMEOUT_MS` (default `30000` ms).
- `GET /api/admin/ai-models/feedback-export` never returns raw `user_id`; it emits a 16-hex-char HMAC-SHA256 `user_hash` (salted via `FEEDBACK_EXPORT_SALT` / `AUTH_CONTEXT_HEADER_SECRET`).

Internal AI Mood endpoints on `ai-media-service` (`x-ai-media-secret` required, not proxied publicly):

```txt
POST /internal/ai/models/load             (multipart/form-data: model_file, version, expected_sha256, feature_schema_json)
GET  /internal/ai/models/active
POST /internal/ai/mood/predict-from-file  ({ media_file_id })
POST /internal/ai/mood/recommend-knn      ({ target_mood, seed_features, prompt, limit, candidates })
POST /internal/ai/maintenance/cleanup     ({ clean_temp_files, rotate_logs })
```

## AI Lyrics

All job routes require `ADMIN`:

```txt
POST /api/media/:id/lyrics/generate
GET  /api/media/:id/ai-jobs
GET  /api/media/:id/ai-jobs/:jobId
GET  /api/media/:id/ai-jobs/:jobId/sync
GET  /api/media/:id/ai-jobs/:jobId/outputs/:format
GET  /api/media/admin/ai/remote-session
PUT  /api/media/admin/ai/remote-session
POST /api/media/admin/ai/remote-session/test
DELETE /api/media/admin/ai/remote-session
```

Generate accepts `mediaFileId`, optional `sourcePreference`, `outputFormats`,
and `forceRegenerate`. Client-supplied filesystem paths and HTTP audio URLs are
rejected. Output download supports `lrc`, `srt`, `vtt`, and `json`.
Stable job statuses are `PENDING`, `QUEUED`, `PROCESSING`, `COMPLETED`,
`FAILED`, and `CANCELLED`. `COMPLETED` with `outputStatus=NOT_GENERATED` is a
valid safe-runtime result.

The internal AI API is not proxied publicly:

```txt
GET  /api/ai-media/health
POST /api/ai-media/lyrics/plan
POST /api/ai-media/lyrics/jobs
GET  /api/ai-media/lyrics/jobs/:taskId
GET  /api/ai-media/lyrics/jobs/:taskId/result
GET  /api/ai-media/lyrics/jobs/:taskId/outputs/:format
GET  /api/ai-media/remote-session
PUT  /api/ai-media/remote-session
POST /api/ai-media/remote-session/test
DELETE /api/ai-media/remote-session
```

Media Core submits `media_file_id`, title, requested outputs, profile, and
`async_mode=true`. Async jobs expose `QUEUED`, `STARTED`/`PROCESSING`,
`COMPLETED`, or `FAILED`, plus `current_stage`, monotonic `progress`, safe
`failure_code`, timestamps, route, and artifact paths. Only successful jobs
report progress `100`.

## Payment

| Auth | Method | Route | Notes |
| --- | --- | --- | --- |
| Public | `GET` | `/api/payment/plans` | active plans |
| USER | `POST` | `/api/payment/orders` | `planCode`, `provider` |
| USER | `GET` | `/api/payment/orders/:id` | owner only |
| USER | `POST` | `/api/payment/orders/:id/mock-success` | owner only |
| USER | `POST` | `/api/payment/orders/:id/mock-fail` | owner only |
| USER | `POST` | `/api/payment/orders/:id/vnpay-url` | owner only |
| USER | `GET` | `/api/payment/users/me/subscription` | current user |
| USER | `GET` | `/api/payment/users/me/entitlements` | current user |
| Public | `GET` | `/api/payment/vnpay/return` | browser callback |
| Public | `GET` | `/api/payment/vnpay/ipn` | server callback |

The user ID comes from trusted gateway context, not request body data.
Entitlements return `premium`, `planCode`, `subscriptionStatus`, and
`currentPeriodEnd`. MOCK remains the local default; VNPay remains disabled
until credentials are configured.

## Search

| Auth | Method | Route |
| --- | --- | --- |
| Public | `GET` | `/api/search` |
| Public | `GET` | `/api/search/suggestions` |
| ADMIN | `POST` | `/api/search/index/media` |
| ADMIN | `DELETE` | `/api/search/index/media/:mediaId` |

Search parameters:

```txt
q, type, mediaType, accessTier, artist, album, genre,
sort=relevance|popular|newest, limit, offset
```

Blank `q` is discovery mode. Public results always require ACTIVE/PUBLIC.
`q` is limited to 120 characters. Relevance mode preserves exact and prefix
ranking, then may add bounded accent-insensitive Damerau-Levenshtein fuzzy
matches. Queries shorter than three normalized characters use exact/partial
matching only. Existing filters remain active during fuzzy candidate
selection.

Result items may add `searchScore`, `matchType`, `matchedField`,
`normalizedQuery`, and `fuzzyFallbackUsed`. The `data.query` object contains
the original query, normalized query, and whether the returned page used fuzzy
fallback. This is lexical rule-based matching, not semantic or AI search.

Stable pagination:

```json
{
  "data": {
    "items": [],
    "pagination": {
      "limit": 20,
      "offset": 0,
      "count": 0,
      "total": 0,
      "hasMore": false
    }
  }
}
```

Suggestions require `q` and may return `MEDIA`, `ARTIST`, `ALBUM`, or `GENRE`.

## Stable Errors

| HTTP | Code | Meaning |
| --- | --- | --- |
| `400` | `VALIDATION_ERROR` | invalid fields |
| `401` | `UNAUTHORIZED` | authentication required |
| `401` | `INVALID_TOKEN` | invalid/expired token |
| `403` | `FORBIDDEN` | role, ownership, or entitlement denied |
| `409` | `DUPLICATE_RESOURCE` | unique conflict |
| `409` | `AI_AUDIO_INPUT_REQUIRED` | no usable audio |
| `413` | `REQUEST_TOO_LARGE` | gateway body limit |
| `416` | `INVALID_RANGE` | unsatisfiable byte range |
| `429` | `RATE_LIMITED` | gateway rate limit |
| `502` | `AI_MEDIA_UNAVAILABLE` | AI service unavailable |
| `503` | `AI_MEDIA_INTEGRATION_DISABLED` | AI disabled |
| `503` | `SERVICE_UNAVAILABLE` | downstream unavailable |

Domain-specific `404` and `409` codes remain stable where already implemented.

## Ownership

- `auth-service` owns `auth_db`.
- `media-core-service` owns `media_core_db`.
- `payment-service` owns `payment_db` and subscription entitlement.
- `search-service` owns derived `search_db`.
- `ai-media-service` owns internal SQLite/cache metadata.

Services exchange cross-domain data through HTTP and do not write another
service's database.
