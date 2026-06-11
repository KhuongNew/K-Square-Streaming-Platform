# Database Schema Blueprint

This document is the platform-level database design reference. It defines
ownership and future table contracts without implementing service runtime code.
Each service owns its schema and migrations.

## Cross-Service Rules

- `auth_db`, `media_core_db`, `payment_db`, and `search_db` are separate
  schemas/databases with separate service credentials.
- Never add foreign keys across service databases.
- A column such as `user_id` in `media_core_db` or `payment_db` stores the
  stable ID issued by `auth-service`; it is a logical reference only.
- Service APIs or events validate external IDs and reconcile stale derived
  data.
- Use UTC timestamps in application and database operations.
- Store file/object paths and metadata in MySQL, not large media, lyrics, or
  subtitle payloads unless a later service-specific decision requires it.

## Auth DB

Source of truth: `auth-service`, MySQL schema `auth_db`.

| Table | Purpose and key fields |
| --- | --- |
| `users` | Identity record: unique normalized `email`, bcrypt `password_hash`, `display_name`, account `status`, timestamps. |
| `roles` | Stable role names `USER`, `ADMIN`, and `PREMIUM`. |
| `user_roles` | Many-to-many user-role assignment with a composite primary key. |
| `refresh_tokens` | SHA-256 token hash, owner, expiry, revocation time, and creation time. Raw tokens are never stored. |
| `password_reset_tokens` | Optional future flow using a token hash, expiry, and one-time `used_at` marker. |

The current auth implementation depends on `ACTIVE` users, assigns `USER` at
registration, reads roles for JWT payloads, and revokes refresh tokens by
`token_hash`. Only safe user fields are mapped into API responses.

## Media Core DB

Source of truth: future `media-core-service`, MySQL schema `media_core_db`.

### Catalog and Files

| Table | Recommended fields and constraints |
| --- | --- |
| `media_items` | `id`, `title`, `description`, `media_type`, optional `album_id`, `duration_ms`, `release_date`, `visibility`, `status`, artwork path, timestamps. Index status, visibility, title, and album. |
| `media_files` | `id`, `media_id`, `quality`, storage path/object key, MIME type, codec, bitrate, size, checksum, duration, timestamps. Unique `(media_id, quality)` where appropriate. Quality values: `LOW_96`, `NORMAL_128`, `HIGH_320`, `ORIGINAL`. |
| `artists` | `id`, unique slug, name, biography, image path, timestamps. |
| `albums` | `id`, title, optional primary artist reference, release date, artwork path, timestamps. |
| `genres` | `id`, unique name and slug. |
| `media_artists` | `media_id`, `artist_id`, credit role, display order; composite key or unique relationship key. |
| `media_genres` | `media_id`, `genre_id`; composite primary key. |

`media_files` enables clients to select a streaming quality without duplicating
the logical media item. Storage paths should point to object/file storage;
stream authorization and byte-range delivery belong to service/API design.

### User Library and Playlists

| Table | Recommended fields and constraints |
| --- | --- |
| `playlists` | `id`, logical `owner_user_id`, name, description, visibility (`PUBLIC`/`PRIVATE`), artwork path, timestamps. |
| `playlist_items` | `playlist_id`, `media_id`, position, added-by user ID, timestamp. Enforce stable ordering and prevent duplicate positions. |
| `favorites` | Logical `user_id`, `media_id`, timestamp; unique `(user_id, media_id)`. |
| `play_history` | `id`, logical `user_id`, `media_id`, played timestamp, progress/duration, completion flag, optional device/session metadata. Index user plus played time. |
| `user_saved_playlists` | Logical `user_id`, `playlist_id`, saved timestamp; unique `(user_id, playlist_id)`. |

Saving a playlist creates only a `user_saved_playlists` relationship. It must
not copy `playlist_items`, so updates remain attached to the original playlist.
Private playlist access must be enforced by `media-core-service`.

### Lyrics, Subtitles, and AI Jobs

| Table | Recommended fields and constraints |
| --- | --- |
| `lyrics_tracks` | `id`, `media_id`, language, format (`LRC`, `SRT`, `VTT`, `JSON`), source, storage/output path, version/status, timestamps. |
| `subtitle_tracks` | `id`, `media_id`, language, format, source, storage/output path, version/status, timestamps. |
| `ai_processing_jobs` | `id`, `media_id`, unique external `task_id`, job type/mode, status, progress, requested-by user ID, input/output paths, error summary, started/completed timestamps, created/updated timestamps. |

`task_id` and output paths reference results produced by `ai-media-service`.
They are not foreign keys into its SQLite database. `media-core-service` owns
the public association between generated artifacts and a media item.

## Payment DB

Source of truth: future `payment-service`, MySQL schema `payment_db`.

| Table | Recommended fields and constraints |
| --- | --- |
| `plans` | `id`, unique code, name, price, currency, billing interval, duration, active flag, feature metadata, timestamps. |
| `subscriptions` | `id`, logical `user_id`, `plan_id`, status, start/end/current-period dates, cancellation time, provider reference, timestamps. Index user and status. |
| `payment_orders` | `id`, unique order code, logical user ID, plan ID, amount, currency, provider, status, expiry, provider order reference, timestamps. |
| `payment_transactions` | `id`, order ID, unique provider transaction reference, type/status, amount, raw-safe response metadata, paid/failure timestamps, created time. |
| `payment_callbacks` | `id`, provider, unique event/reference key, payload hash or redacted payload, verification status, processing status/error, received/processed timestamps. |
| `invoices` | Optional immutable billing snapshot: invoice number, user/order/subscription references, totals, currency, status, issue/due/paid dates. |

Callbacks and transaction references must be idempotent. Sensitive payment
credentials and unrestricted provider payloads must not be stored. Auth may
carry a temporary `PREMIUM` claim for MVP authorization, but
`payment-service` owns subscription and transaction truth.

## Search DB or Index

Search is derived data. `media_core_db` remains the source of truth for media,
playlist, lyrics, and subtitle metadata.

### MVP

Use indexed MySQL `LIKE` queries or MySQL full-text indexes inside
`media-core-service`. Do not introduce `search_db` until a separate search
service has a concrete synchronization path.

### Later Search Service

| Table/index | Purpose |
| --- | --- |
| `search_documents` | Denormalized document keyed by source type and source ID, searchable text, filters, ranking fields, source version, and indexed timestamp. |
| `search_sync_state` | Per source/partition cursor, last event/version, status, error, and update timestamp for replay and monitoring. |

These concepts can be implemented in MySQL `search_db` or mapped to
Elasticsearch, OpenSearch, or Meilisearch documents and sync metadata. Deletes
and visibility changes must propagate from source services.

## Delivery Sequence

1. P2.1 verifies `auth_db` against the current auth repository queries.
2. P3.0 converts the media-core blueprint into an owned, executable schema.
3. P3.1 implements `media-core-service` against that schema.
4. Payment and search schemas are created only when their owning service batch
   begins.
