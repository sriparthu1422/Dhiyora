# Database

- PostgreSQL 18 (Docker, see `docker-compose.yml`), accessed through Prisma 7 with the `pg` driver adapter.
- Schema: [`prisma/schema.prisma`](../../prisma/schema.prisma). Migrations: `prisma/migrations/`.
- Prisma CLI configuration: [`apps/api/prisma.config.ts`](../../apps/api/prisma.config.ts) (reads the root `.env`).
- Generated client: `apps/api/src/generated/prisma/` (not committed; created by `pnpm install` / `pnpm db:generate`).

## Databases

| Database       | Used by                                                                                  |
| -------------- | ---------------------------------------------------------------------------------------- |
| `dhiyora`      | Local development (`DATABASE_URL`)                                                       |
| `dhiyora_test` | Automated integration tests (`TEST_DATABASE_URL`), created by `docker/postgres/init.sql` |

## Status

Sprint 1 configures the connection only (no models). The Layer 1 entities are added in
Sprint 2 (Phase 1.2) and documented here.
