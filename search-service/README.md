# Search Service

`search-service` owns a denormalized, derived search index for K-Square. It is
not the source of truth. Media catalog state remains owned by
`media-core-service`.

## Responsibilities

- store searchable projections of media and future artist, album, and playlist data
- return public, active search results
- provide deterministic accent-insensitive and typo-tolerant fuzzy fallback
- provide ranked, deduplicated title/artist/album/genre suggestions
- accept internal development indexing and deletion requests
- record basic index events for later synchronization work

This service must not edit media-core data, read another service's database, or
run recommendation logic. IDs such as `source_id` are logical references only;
there are no cross-database foreign keys.

Elasticsearch, OpenSearch, Meilisearch, semantic search, personalization, and
production authorization for internal indexing endpoints are not implemented.
Media-core performs best-effort automatic media indexing.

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

For an existing database created before Batch P20, run the index migration
once:

```powershell
Get-Content -Raw search-service/database/migrations/001-add-search-discovery-indexes.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

The migration is non-destructive. Fresh databases receive the same indexes
from `schema.sql`.

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Service health |
| `GET` | `/api/search` | Search active public documents |
| `GET` | `/api/search/suggestions` | Lightweight suggestions |
| `POST` | `/api/search/index/media` | Internal/dev media upsert |
| `POST` | `/api/search/index/media/popularity` | Bounded popularity update |
| `DELETE` | `/api/search/index/media/:mediaId` | Idempotent media index deletion |

The index-maintenance routes require `ADMIN` through the API Gateway. Direct
port `4004` maintenance calls also require
`x-search-internal-secret: <SEARCH_INTERNAL_SECRET>`. Public search and
suggestions remain unauthenticated.

Search defaults to document type `MEDIA`, sort `relevance`, limit `20`, and
offset `0`. Blank `q` is an intentional discovery query ordered by popularity
and recent update time.
Suggestions require at least one query character and default to limit `10`.

Supported search parameters:

| Parameter | Values |
| --- | --- |
| `q` | Optional text, normalized and limited to 120 characters |
| `type` | `MEDIA`, `ARTIST`, `ALBUM`, `PLAYLIST`; default `MEDIA` |
| `mediaType` | `AUDIO`, `VIDEO`, `PODCAST` |
| `accessTier` | `FREE`, `PREMIUM` |
| `artist` | Case-insensitive artist-name match |
| `album` | Case-insensitive album-name match |
| `genre` | Case-insensitive genre-name match |
| `sort` | `relevance`, `popular`, `newest` |
| `limit` | `1` to `100` |
| `offset` | Non-negative integer |

Public results always require `status=ACTIVE` and `visibility=PUBLIC`.

Relevance ranking remains deterministic. Exact title/artist matches rank first,
followed by accent-insensitive normalized exact matches, prefixes,
partial/token matches, then bounded fuzzy matches. Title and artist fuzzy
matches carry more weight than album, genre, or description matches.
Popularity, update time, and document ID are stable tie-breakers.

Query normalization lowercases text, applies Unicode normalization, removes
Vietnamese diacritics (`đ` becomes `d`), treats punctuation, hyphens, and
underscores as spaces, collapses repeated whitespace, and retains the original
query in response metadata.

Fuzzy fallback uses bounded Damerau-Levenshtein comparison, including adjacent
transpositions. Queries shorter than three normalized characters do not use
fuzzy matching. Normal queries allow one or two edits depending on length,
with stricter similarity for short and long queries. SQL first selects at most
300 candidates using deterministic 2-3 character anchors and all existing
catalog filters; the service never loads the entire index.

Search result items preserve existing fields and may add:

```json
{
  "searchScore": 93,
  "matchType": "FUZZY",
  "matchedField": "TITLE",
  "normalizedQuery": "duong mua",
  "fuzzyFallbackUsed": true
}
```

The response also includes:

```json
{
  "query": {
    "original": "Đuong-mua",
    "normalized": "duong mua",
    "fuzzyFallbackUsed": true
  }
}
```

Existing `relevance_score` and pagination fields remain compatible. Blank `q`
still uses discovery mode. Fuzzy expansion applies to relevance sorting and
does not bypass ACTIVE/PUBLIC or media/access/artist/album/genre filters.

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

Direct local indexing requires:

```env
SEARCH_INTERNAL_SECRET=dev_search_internal_secret
```

## Search and Suggestions

```powershell
Invoke-RestMethod "http://localhost:4004/api/search?q=demo" |
  ConvertTo-Json -Depth 10

Invoke-RestMethod "http://localhost:4004/api/search?q=demmo" |
  ConvertTo-Json -Depth 10

Invoke-RestMethod "http://localhost:4004/api/search?q=duong%20mua" |
  ConvertTo-Json -Depth 10

Invoke-RestMethod "http://localhost:4004/api/search?q=demo&mediaType=AUDIO&accessTier=FREE&genre=Pop&sort=relevance&limit=20&offset=0" |
  ConvertTo-Json -Depth 10

Invoke-RestMethod "http://localhost:4004/api/search/suggestions?q=ks" |
  ConvertTo-Json -Depth 10
```

Suggestions prioritize media titles, may also return `ARTIST`, `ALBUM`, and
`GENRE` entries, remove duplicate labels within each suggestion type, and
exclude unavailable media.

Delete the derived document:

```powershell
Invoke-RestMethod -Method Delete `
  -Uri http://localhost:4004/api/search/index/media/1
```

Media Core P28 sends the materialized, real `play_history` popularity score in
batches of at most 500 items. Updates are idempotent and affect existing MEDIA
projections only. Exact/fuzzy relevance remains primary; popularity is a
secondary deterministic tie-break and powers `sort=popular` and blank-query
discovery.

This is rule-based lexical fuzzy matching, not semantic or AI search. It does
not infer meaning, synonyms, user intent, or personalized ranking.
