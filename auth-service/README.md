# Auth Service

`auth-service` owns user identity data for K-Square Streaming Platform. It handles account registration, login, JWT access tokens, refresh tokens, roles, and authenticated identity lookup.

## Local Setup

```bash
cd auth-service
npm install
cp .env.example .env
npm run dev
```

The service starts on `PORT`, defaulting to `4001`.

## Environment Variables

| Variable | Description | Default |
| --- | --- | --- |
| `PORT` | HTTP port | `4001` |
| `NODE_ENV` | Runtime environment | `development` |
| `DB_HOST` | MySQL host | `localhost` |
| `DB_PORT` | MySQL port | `3306` |
| `DB_USER` | MySQL username | `root` |
| `DB_PASSWORD` | MySQL password | empty |
| `DB_NAME` | MySQL database name | `auth_db` |
| `JWT_SECRET` | JWT signing secret | `change-me` |
| `JWT_EXPIRES_IN` | Access token lifetime | `1h` |
| `BCRYPT_SALT_ROUNDS` | bcrypt salt rounds | `10` |
| `REFRESH_TOKEN_EXPIRES_DAYS` | Refresh token lifetime in days | `30` |

## Database Setup

Create the MySQL schema and default roles:

```bash
mysql -u root -p < database/schema.sql
```

The schema includes `users`, `roles`, `user_roles`, `refresh_tokens`, and a
reserved `password_reset_tokens` table. Password reset endpoints are not part
of the current service implementation.

The current repository queries and schema use the same column contract:

- users are looked up by normalized `email` or `id`
- bcrypt hashes are stored only in `users.password_hash`
- JWT role claims come from `roles` through `user_roles`
- refresh tokens are SHA-256 hashed before storage and can be revoked

API responses are mapped to safe user objects and never include
`password_hash`, refresh-token hashes, or password-reset-token hashes.

## API Endpoints

### `GET /health`

Returns service status, service name, and timestamp.

### `POST /api/auth/register`

Creates a user with the default `USER` role.

```bash
curl -X POST http://localhost:4001/api/auth/register \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"user@example.com\",\"password\":\"Password123\",\"displayName\":\"K User\"}"
```

### `POST /api/auth/login`

Validates credentials and returns an access token, refresh token, and safe user data.

```bash
curl -X POST http://localhost:4001/api/auth/login \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"user@example.com\",\"password\":\"Password123\"}"
```

### `POST /api/auth/refresh`

Accepts a refresh token and returns a new access token.

```bash
curl -X POST http://localhost:4001/api/auth/refresh \
  -H "Content-Type: application/json" \
  -d "{\"refreshToken\":\"<refresh-token>\"}"
```

### `GET /api/auth/me`

Requires `Authorization: Bearer <token>` and returns current user data and roles.

```bash
curl http://localhost:4001/api/auth/me \
  -H "Authorization: Bearer <access-token>"
```

### `POST /api/auth/logout`

Stateless logout by default. If `refreshToken` is provided, the token is revoked.

```bash
curl -X POST http://localhost:4001/api/auth/logout \
  -H "Content-Type: application/json" \
  -d "{\"refreshToken\":\"<refresh-token>\"}"
```

## Service Boundary

This service must not handle:

- media metadata
- playlist data or playlist workflows
- payment orders, callbacks, or subscription billing
- search indexing or search queries
- AI jobs, transcription, lyrics generation, or subtitle processing
