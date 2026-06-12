# Search Service

`search-service` owns a denormalized, derived search index for K-Square. It is
not the source of truth. Media catalog state remains owned by
`media-core-service`.

## Responsibilities

- store searchable projections of media and future artist, album, and playlist data
- return public, active search results
- provide lightweight suggestions
- accept internal development indexing and deletion requests
- record basic index events for later synchronization work

This service must not edit media-core data, read another service's database, or
run recommendation logic. IDs such as `source_id` are logical references only;
there are no cross-database foreign keys.

Elasticsearch, OpenSearch, Meilisearch, automatic media-core synchronization,
and production authorization for internal indexing endpoints are not
implemented in this batch.

## Local Setup

```powershell
cd search-service
Copy-Item .env.example .env
npm install
npm run dev
```

The service listens on port `4004` by default.

## Database Setup

From the repository root:

```powershell
docker compose up -d mysql

Get-Content -Raw search-service/database/schema.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

The schema creates:

- `search_documents`
- `search_suggestions`
- `search_index_events`

`search_documents` stores derived snapshots only. Reindexing the same
`source_type` and `source_id` updates the existing document.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Service health |
| `GET` | `/api/search` | Search active public documents |
| `GET` | `/api/search/suggestions` | Lightweight suggestions |
| `POST` | `/api/search/index/media` | Internal/dev media upsert |
| `DELETE` | `/api/search/index/media/:mediaId` | Idempotent media index deletion |

Search defaults to document type `MEDIA`, limit `20`, and offset `0`.
Suggestions require at least one query character and default to limit `10`.

## Index a Media Document

```powershell
$doc = @{
  mediaItemId = 1
  title = "K-Square Demo"
  slug = "k-square-demo"
  description = "Demo media item"
  artistNames = @("Demo Artist")
  albumName = "Demo Album"
  genreNames = @("Pop")
  mediaType = "AUDIO"
  visibility = "PUBLIC"
  status = "ACTIVE"
  accessTier = "FREE"
  coverUrl = $null
  popularityScore = 0
} | ConvertTo-Json

Invoke-RestMethod -Method Post `
  -Uri http://localhost:4004/api/search/index/media `
  -ContentType application/json `
  -Body $doc | ConvertTo-Json -Depth 10
```

The service builds `searchable_text` from title, description, artist names,
album name, and genre names. It does not call `media-core-service`.

## Search and Suggestions

```powershell
Invoke-RestMethod "http://localhost:4004/api/search?q=demo" |
  ConvertTo-Json -Depth 10

Invoke-RestMethod "http://localhost:4004/api/search/suggestions?q=ks" |
  ConvertTo-Json -Depth 10
```

Delete the derived document:

```powershell
Invoke-RestMethod -Method Delete `
  -Uri http://localhost:4004/api/search/index/media/1
```

Media-core event/API integration and resilient index synchronization will be
added in a later batch.
