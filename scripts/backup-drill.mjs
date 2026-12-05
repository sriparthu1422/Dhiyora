#!/usr/bin/env node
/**
 * S12-3: backup and restore drill (docs/testing/backup-and-restore.md).
 *
 * Backs up a database from the local PostgreSQL container with pg_dump, restores it into a new,
 * temporary database with pg_restore, and compares the exact row count of every table. The
 * source is only read. The temporary database and the backup file are removed afterwards.
 *
 * Usage: pnpm db:backup-drill [database]   (default: dhiyora_test)
 * Needs: pnpm db:up (the compose `postgres` service). No other tools.
 */
import { execFileSync } from 'node:child_process';

const source = process.argv[2] ?? 'dhiyora_test';
const target = 'dhiyora_restore_drill';
if (!/^[a-z_][a-z0-9_]*$/.test(source) || source === target) {
  console.error(`Not a usable database name: ${source}`);
  process.exit(2);
}

/** Runs a shell command inside the postgres container (its own POSTGRES_USER). */
function inContainer(script) {
  return execFileSync('docker', ['compose', 'exec', '-T', 'postgres', 'sh', '-c', script], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
}

/** Exact row count of every table in the public schema: `table|count` lines, sorted. */
function rowCounts(database) {
  const sql =
    "SELECT format('SELECT %L || ''|'' || count(*) FROM public.%I', tablename, tablename) " +
    "FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename \\gexec";
  return inContainer(
    `printf '%s\\n' "${sql}" | psql -U "$POSTGRES_USER" -d ${database} -At -v ON_ERROR_STOP=1`,
  )
    .trim()
    .split('\n')
    .filter(Boolean)
    .sort();
}

const dump = '/tmp/dhiyora-drill.dump';
const started = Date.now();
try {
  console.log(`1. Backing up ${source} (pg_dump, custom format)…`);
  inContainer(`pg_dump -U "$POSTGRES_USER" -d ${source} -Fc -f ${dump}`);
  const size = inContainer(`stat -c %s ${dump}`).trim();
  console.log(`   backup: ${size} bytes`);

  console.log(`2. Restoring into a new database ${target} (pg_restore)…`);
  inContainer(
    `dropdb -U "$POSTGRES_USER" --if-exists ${target} && createdb -U "$POSTGRES_USER" ${target}`,
  );
  inContainer(`pg_restore -U "$POSTGRES_USER" -d ${target} --no-owner --exit-on-error ${dump}`);

  console.log('3. Comparing the row count of every table…');
  const before = rowCounts(source);
  const after = rowCounts(target);
  const differences = before.filter((line, i) => line !== after[i]);
  for (const line of before) console.log(`   ${line.replace('|', ': ')}`);
  if (before.length === 0 || before.length !== after.length || differences.length > 0) {
    console.error(`FAILED: ${before.length} tables backed up, ${after.length} restored.`);
    for (const line of differences) console.error(`   differs: ${line}`);
    process.exitCode = 1;
  } else {
    const rows = before.reduce((sum, line) => sum + Number(line.split('|')[1]), 0);
    console.log(
      `PASSED: ${before.length} tables, ${rows} rows restored identically in ${Date.now() - started} ms.`,
    );
  }
} finally {
  inContainer(`dropdb -U "$POSTGRES_USER" --if-exists ${target}; rm -f ${dump}`);
}
