# Implementation Roadmap

## Recommended Order

```txt
P1.0 Root skeleton + architecture docs
P2 Auth service
P3 Media core service
P4 Media core -> AI media integration
P5 API gateway
P6 Frontend core integration
P7 Payment service
P8 Basic search
P9 Search service + Elasticsearch/OpenSearch/Meilisearch upgrade
P10 AI recommendation foundation
P11 Docker compose / deployment hardening
```

## Notes

- Search and recommendation are part of the project vision, but they are not the first implementation priority.
- Basic search can start inside `media-core-service`.
- Elasticsearch, OpenSearch, or Meilisearch can be added later for fuzzy search, autocomplete, lyrics search, and public playlist discovery.
- AI recommendation should come after user behavior data exists, including play history, liked songs, playlists, and genre preference.
