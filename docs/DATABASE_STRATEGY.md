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
- `media-core-service` is the source of truth for public media, lyrics, and subtitle metadata.
- `ai-media-service` SQLite is internal job/cache metadata only.
- `ai-media-service` should not store full subtitle contents in SQLite, only metadata and output paths.

## Planned Table Groups

### Auth

- `users`
- `roles`
- `user_roles`
- `refresh_tokens`

### Media Core

- `media_items`
- `media_files`
- `artists`
- `albums`
- `genres`
- `media_artists`
- `playlists`
- `playlist_items`
- `favorites`
- `play_history`
- `lyrics_tracks`
- `subtitle_tracks`
- `ai_processing_jobs`

### Payment

- `plans`
- `subscriptions`
- `payment_orders`
- `payment_transactions`
- `payment_callbacks`

### Search

- First phase can use media-core DB search.
- Later phase can use Elasticsearch, OpenSearch, or Meilisearch indexes.
