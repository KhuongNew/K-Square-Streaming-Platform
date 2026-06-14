# Service Boundaries

| Service | Responsibilities | Owns database? | Can call | Must not handle |
| --- | --- | --- | --- | --- |
| `frontend` | User interface, client-side routing, playback UI, forms, user interactions | No | `api-gateway` | Business logic, direct database access, direct internal service orchestration |
| `api-gateway` | Routing, authentication boundary, request aggregation where needed, public API entry point | No | `auth-service`, `media-core-service`, `payment-service`, `search-service` | Core business logic, payment processing logic, media ownership, AI processing |
| `auth-service` | Users, JWT, refresh tokens, roles, authentication, authorization identity data | Yes | None by default; may publish auth-related events later | Media metadata, playlists, payments, AI processing, search indexing |
| `media-core-service` | Media items, artists, albums, genres, playlists, liked songs, play history, deterministic recommendations, lyrics/subtitle metadata, AI job orchestration | Yes | `ai-media-service`, `payment-service` entitlement API, `search-service` | User credential storage, payment transactions, AI model execution |
| `ai-media-service` | AI processing only: transcription, lyrics/subtitle generation, alignment, output files, internal processing metadata/cache | Yes, internal SQLite for now | None by default; returns job status/results to callers | Users, payment, playlists, public platform media metadata |
| `payment-service` | VNPay, MoMo, payment orders, subscription transactions, payment callbacks, subscription state | Yes | `auth-service` or `media-core-service` later only through APIs/events if needed | Authentication ownership, media metadata, AI processing, search |
| `search-service` | Derived catalog index, deterministic ranking, suggestions, and lexical fuzzy search | Yes, `search_db` | Receives media projections through its HTTP indexing API | Source-of-truth media ownership, payments, authentication, AI processing, semantic recommendations |
