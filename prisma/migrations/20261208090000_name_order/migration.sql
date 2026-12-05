-- Sprint 12 (S12-6, ADR 0015): names sort alphabetically whatever their case, the same on every server.
-- "und-x-icu" is PostgreSQL's built-in ICU root collation. It is deterministic, so equality, unique
-- constraints and searches behave exactly as before; only the order changes ("alice" < "Bob").
-- Prisma does not track column collations, so this has no counterpart in schema.prisma.

ALTER TABLE "User" ALTER COLUMN "name" TYPE TEXT COLLATE "und-x-icu";
ALTER TABLE "School" ALTER COLUMN "name" TYPE TEXT COLLATE "und-x-icu";
ALTER TABLE "Class" ALTER COLUMN "name" TYPE TEXT COLLATE "und-x-icu";
ALTER TABLE "Subject" ALTER COLUMN "name" TYPE TEXT COLLATE "und-x-icu";
