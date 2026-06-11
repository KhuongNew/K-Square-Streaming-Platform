# Database Strategy

## Ownership

```txt
auth-service        -> MySQL schema/database: auth_db
media-core-service  -> MySQL schema/database: media_core_db
payment-service     -> MySQL schema/database: payment_db
search-service      -> search_db first, Elasticsearch/OpenSearch/Meilisearch later
ai-media-service    -> SQLite internal metadata/cache for now
```

## Rules

- No cross-service direct database access.
- Services communicate through APIs and events.
- Database users should be scoped to their owning schema; a service must not
  receive credentials for another service's database.
- IDs from another service are logical references only. Do not create
  cross-schema foreign keys; validate or reconcile them through APIs/events.
- Schema migrations and operational cleanup jobs belong to the service that
  owns the data.
- `media-core-service` is the source of truth for public media, lyrics, and subtitle metadata.
- `ai-media-service` SQLite is internal job/cache metadata only.
- `ai-media-service` should not store full subtitle contents in SQLite, only metadata and output paths.

Detailed table, relationship, indexing, and lifecycle guidance is maintained
in [`DATABASE_SCHEMA_BLUEPRINT.md`](./DATABASE_SCHEMA_BLUEPRINT.md).

## Planned Table Groups

### Auth

- `users`
- `roles`
- `user_roles`
- `refresh_tokens`
- `password_reset_tokens` (reserved for a later password reset flow)

### Media Core

- `media_items`
- `media_files`
- `artists`
- `albums`
- `genres`
- `media_artists`
- `media_genres`
- `playlists`
- `playlist_items`
- `favorites`
- `play_history`
- `user_saved_playlists`
- `lyrics_tracks`
- `subtitle_tracks`
- `ai_processing_jobs`

### Payment

- `plans`
- `subscriptions`
- `payment_orders`
- `payment_transactions`
- `payment_callbacks`
- `invoices` (optional)

### Search

- Search data is derived and must not become the source of truth.
- First phase can use MySQL `LIKE` or full-text indexes in `media_core_db`.
- Later phase can use `search_documents` and `search_sync_state` in
  `search_db`, or Elasticsearch, OpenSearch, or Meilisearch.
