# Local MySQL Development

The root Compose file provides MySQL 8 for local backend development. The init
script creates the platform databases only. Each service remains responsible
for its own schema; `auth-service/database/schema.sql` is the source of truth
for `auth_db`.

The credentials below are development-only and must not be reused in deployed
environments.

## Start MySQL

From the repository root:

```bash
docker compose up -d mysql
docker compose ps mysql
```

Wait until the container reports `healthy`.

## Default Connection

| Setting | Value |
| --- | --- |
| Host from the local machine | `localhost` |
| Host port | `3307` |
| Container port | `3306` |
| User | `root` |
| Password | `ksquare_dev_root` |
| Auth database | `auth_db` |
| Container | `k_square_mysql` |

The init script also creates `media_core_db`, `payment_db`, and `search_db`.
It runs only when Docker initializes a new, empty MySQL volume.

## Import the Auth Schema

Start MySQL first, then import the auth-owned schema from the repository root.

PowerShell:

```powershell
Get-Content -Raw auth-service/database/schema.sql |
  docker compose exec -T mysql mysql -uroot -pksquare_dev_root
```

Bash:

```bash
docker compose exec -T mysql mysql -uroot -pksquare_dev_root \
  < auth-service/database/schema.sql
```

Confirm the tables:

```bash
docker compose exec mysql mysql -uroot -pksquare_dev_root \
  -e "USE auth_db; SHOW TABLES;"
```

## Configure Auth Service

Copy `auth-service/.env.docker.example` to `auth-service/.env`, then set a
non-default `JWT_SECRET`. When the Node.js service runs directly on the host,
it connects through `localhost:3307`.

```bash
cd auth-service
npm install
npm start
```

If auth-service is later run inside Compose, use `DB_HOST=mysql` and
`DB_PORT=3306` instead.

## Reset Local MySQL

Stop the stack without deleting data:

```bash
docker compose down
```

Remove only the MySQL container and named volume, then recreate MySQL:

```bash
docker compose stop mysql
docker compose rm -f mysql
docker volume rm k_square_mysql_data
docker compose up -d mysql
```

Warning: `docker volume rm k_square_mysql_data` permanently deletes all local
MySQL data, including `auth_db`. It does not remove the Redis volume. Re-import
the auth schema after the new MySQL volume is healthy.
