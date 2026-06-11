# Media Core Service

`media-core-service` owns the platform's media catalog and library domain. This
foundation implements media item metadata CRUD and establishes the database
schema for files, artists, albums, genres, playlists, user library activity,
lyrics/subtitle metadata, and future AI processing job metadata.

## Responsibility and Ownership

This service owns:

- media items and audio/video file variants
- artists, albums, and genres
- playlists, favorites, saved playlists, and play history
- lyrics and subtitle metadata plus external storage paths
- platform-side metadata for future AI processing jobs

This service must not handle user credentials, JWT issuance, payment
transactions, search indexes, or AI model execution. User IDs are logical
references to `auth-service`; there are no cross-database foreign keys.

## Local Setup

```bash
cd media-core-service
npm install
cp .env.example .env
npm run dev
```

The service listens on port `4002` by default.

## Database Setup

Start the root Docker MySQL service:

```bash
docker compose up -d mysql
```

Import the media-owned schema from the repository root.

PowerShell:

```powershell
Get-Content -Raw media-core-service/database/schema.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

Bash:

```bash
docker compose exec -T mysql mysql -uroot -pksquare_dev_root \
  < media-core-service/database/schema.sql
```

The schema stores lyrics/subtitle content outside MySQL and keeps only metadata
and storage URLs.

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Service status |
| `GET` | `/api/media` | Public active media list |
| `GET` | `/api/media/:id` | Public active media item |
| `POST` | `/api/media` | Create basic media metadata |
| `PUT` | `/api/media/:id` | Update basic media metadata |
| `DELETE` | `/api/media/:id` | Soft-delete media metadata |

List filters include `type`, `q`, `limit`, and `offset`.

### Create Example

```bash
curl -X POST http://localhost:4002/api/media \
  -H "Content-Type: application/json" \
  -d "{\"title\":\"K-Square Demo\",\"mediaType\":\"AUDIO\",\"visibility\":\"PUBLIC\",\"accessTier\":\"FREE\"}"
```

### List Example

```bash
curl "http://localhost:4002/api/media?type=AUDIO&q=demo&limit=20&offset=0"
```

### Update Example

```bash
curl -X PUT http://localhost:4002/api/media/1 \
  -H "Content-Type: application/json" \
  -d "{\"coverUrl\":\"https://example.com/covers/demo.jpg\"}"
```

### Delete Example

```bash
curl -X DELETE http://localhost:4002/api/media/1
```

Authentication and administrator authorization are intentionally deferred to
the gateway/auth integration. These write endpoints must be protected before
public deployment.

AI integration is not implemented in this batch. Batch P4 will add
`media-core-service` orchestration calls to `ai-media-service`; the current
`ai_processing_jobs` table is metadata foundation only.
