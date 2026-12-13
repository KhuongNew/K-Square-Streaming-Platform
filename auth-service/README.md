# Auth Service

`auth-service` owns user identity data for K-Square Streaming Platform. It
handles registration, email verification, login, JWT and refresh tokens, roles,
identity lookup, profile password changes, and OTP email password recovery.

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
| `SMTP_ENABLED` | Enable transactional email delivery | `false` |
| `SMTP_HOST` / `SMTP_PORT` | Generic SMTP server | empty / `587` |
| `SMTP_SECURE` | Use implicit SMTP TLS | `false` |
| `SMTP_USER` / `SMTP_PASS` | Optional SMTP credentials | empty |
| `SMTP_FROM_NAME` / `SMTP_FROM_EMAIL` | Sender identity | `K-Square` / empty |
| `PUBLIC_FRONTEND_URL` | Public frontend base URL used in verification links | `http://localhost:5173` |
| `PASSWORD_RESET_PEPPER` | Secret HMAC key for OTP hashes | required |
| `PASSWORD_RESET_OTP_TTL_SECONDS` | OTP lifetime | `600` |
| `PASSWORD_RESET_TOKEN_TTL_SECONDS` | Reset-token lifetime | `600` |
| `PASSWORD_RESET_RESEND_COOLDOWN_SECONDS` | Resend cooldown | `60` |
| `PASSWORD_RESET_MAX_ATTEMPTS` | Wrong OTP attempt limit | `5` |
| `EMAIL_VERIFICATION_PEPPER` | Secret HMAC key for email verification-link hashes | `PASSWORD_RESET_PEPPER` fallback |
| `EMAIL_VERIFICATION_TOKEN_TTL_SECONDS` | Email verification-link lifetime | `600` |
| `EMAIL_VERIFICATION_OTP_TTL_SECONDS` | Backward-compatible fallback for verification-link lifetime | `600` |
| `EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS` | Verification email resend cooldown | `60` |
| `EMAIL_VERIFICATION_MAX_ATTEMPTS` | Legacy verification request attempt limit | `5` |

## Database Setup

Create the MySQL schema and default roles:

```bash
mysql -u root -p < database/schema.sql
```

Fresh databases include `password_reset_requests`. Apply the existing-volume
migration with:

```powershell
Get-Content -Raw auth-service/database/migrations/001_password_reset_requests.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root auth_db
```

The legacy reserved `password_reset_tokens` table remains for non-destructive
compatibility but is not used by this flow.

For existing databases, apply email verification support with:

```powershell
Get-Content -Raw auth-service/database/migrations/003_email_verification.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root auth_db
```

The current repository queries and schema use the same column contract:

- users are looked up by normalized `email` or `id`
- bcrypt hashes are stored only in `users.password_hash`
- JWT role claims come from `roles` through `user_roles`
- refresh tokens are SHA-256 hashed before storage and can be revoked
- Password reset OTP values are HMAC-SHA256 hashed with `PASSWORD_RESET_PEPPER`
- email verification links store only an HMAC-SHA256 token hash with
  `EMAIL_VERIFICATION_PEPPER`
- opaque reset tokens are random, hashed, short-lived, and one-time

API responses are mapped to safe user objects and never include
`password_hash`, refresh-token hashes, or password-reset-token hashes.

## API Endpoints

### `GET /health`

Returns service status, service name, and timestamp.

### `POST /api/auth/register`

Creates a user with the default `USER` role and sends a verification email. The
new account stays in `PENDING_EMAIL` until the user clicks the email link and
`/api/auth/verify-email` succeeds.

```bash
curl -X POST http://localhost:4001/api/auth/register \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"user@example.com\",\"password\":\"Password123\",\"displayName\":\"K User\"}"
```

### Email verification

```txt
POST /api/auth/verify-email
POST /api/auth/resend-verification
```

`verify-email` accepts `{ "token": "<verification-token>" }`. The token is only
present in the email link and only its HMAC hash is stored in the database.
After success, the user becomes `ACTIVE` and can log in.
`resend-verification` is generic and cooldown-protected.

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

### Password recovery

```txt
POST /api/auth/forgot-password
POST /api/auth/verify-reset-otp
POST /api/auth/reset-password
```

Forgot-password returns the same message for known and unknown email addresses.
A new OTP invalidates the previous active request. Successful reset changes the
bcrypt password hash and revokes every existing refresh token.

SMTP is provider-neutral and disabled by default. Put real `SMTP_*` values and
a long random `PASSWORD_RESET_PEPPER` / `EMAIL_VERIFICATION_PEPPER` only in an
untracked `.env`. Automated tests inject a fake mail adapter. Manual SMTP E2E
remains pending credentials.

### `POST /api/auth/change-password`

Requires `Authorization: Bearer <token>` and accepts:

```json
{
  "currentPassword": "OldPassword123",
  "newPassword": "NewPassword123"
}
```

The service verifies the current password, updates the bcrypt hash, and revokes
all refresh tokens so the user must log in again.

## Service Boundary

This service must not handle:

- media metadata
- playlist data or playlist workflows
- payment orders, callbacks, or subscription billing
- search indexing or search queries
- AI jobs, transcription, lyrics generation, or subtitle processing
