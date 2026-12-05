# Backup and restore

The security rules ask for backup and recovery to be tested. Sprint 12 adds a drill that runs on the
local PostgreSQL container. Production backups are set up in Sprint 23; this page describes the
procedure they must pass.

## Drill (local)

```bash
pnpm db:up
pnpm db:backup-drill               # the test database (dhiyora_test)
pnpm db:backup-drill dhiyora       # or the development database
```

The drill:

1. Backs up the database with `pg_dump` in the custom format (`-Fc`). The source database is only
   read.
2. Creates an empty database, `dhiyora_restore_drill`, and restores the backup into it with
   `pg_restore --exit-on-error`.
3. Counts the rows of every table in both databases and compares them. This includes
   `_prisma_migrations`, so the restored copy is on the same migration.
4. Deletes the temporary database and the backup file.

It ends with `PASSED: N tables, M rows restored identically` or `FAILED` and the tables that differ
(exit code 1). It uses only the PostgreSQL tools inside the container; nothing else needs to be
installed.

**Checked on 2026-12-05:**

- the test database passed (26 tables, 117 rows, about 5 s);
- a restore with the data left out (`--schema-only`) was reported as FAILED, with the tables that
  differed.

## Production (Sprint 23)

- The managed database must have automatic daily backups and point-in-time recovery, kept for at
  least 7 days.
- Before release, and then every quarter: restore the latest backup into a separate instance,
  run the same row-count comparison and the API health check against it, and record the time it
  took.
- Uploaded files are not in the database; they live in Google Cloud Storage (ADR 0009). Object
  versioning or a backup bucket for them is decided in Sprint 23.
