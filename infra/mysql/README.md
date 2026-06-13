# Local MySQL Development

The root Compose file provides MySQL 8 for local backend development. Each
service remains responsible for its own schema. Compose mounts the current
service `database/schema.sql` files into the MySQL init directory, so fresh
volumes create both databases and tables without maintaining copied schemas.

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

The init process creates `media_core_db`, `payment_db`, and `search_db`, then
loads all four service schemas. Init scripts run only when Docker initializes
a new, empty MySQL volume.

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

For an existing pre-P12 MySQL volume, repeat the same import pattern with
`media-core-service/database/schema.sql`,
`payment-service/database/schema.sql`, and
`search-service/database/schema.sql` as needed. Fresh volumes load all four
schemas automatically.

Schema imports do not upgrade existing table definitions. Apply numbered files
under each service's `database/migrations/` directory in ascending order.
Current upgrades are media-core `001` through `004`, payment `001`, and search
`001`. Run each migration once.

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
MySQL data. It does not remove Redis or uploaded media volumes. The mounted
service schemas are imported automatically when the new MySQL volume starts.

See `docs/DOCKER_DEVELOPMENT.md` for the complete core stack.
