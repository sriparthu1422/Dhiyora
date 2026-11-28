# 0004 — Tenant isolation in the database schema

- **Status:** Accepted
- **Date:** 2026-11-28
- **Source:** Dhiyora implementation plan, Phase 1.2 ("Every school-owned record should have appropriate
  tenant ownership and access restrictions") and test CLS-05.

## Context

Dhiyora supports multiple schools from the beginning. One institution must never see or link to another
institution's records. Application checks (Sprints 4–11) are the primary control, but a bug in one service
should not be able to create cross-school data.

## Decision

1. Every school-owned table stores `schoolId`.
2. Parent tables expose a composite key `@@unique([id, schoolId])` (TeacherProfile, StudentProfile, Class,
   Subject, Assignment, Submission, Quiz).
3. Child tables reference parents through **composite foreign keys including `schoolId`**, e.g.
   `Enrollment(classId, schoolId) → Class(id, schoolId)` and
   `Enrollment(studentId, schoolId) → StudentProfile(id, schoolId)`. PostgreSQL then rejects an enrollment,
   submission, attempt, attendance record or result that mixes schools.
4. Role assignments (`UserRole`) carry an optional `schoolId`; null means platform-wide. Duplicate
   platform-wide roles are prevented by a **partial unique index**, which uses Prisma's `partialIndexes`
   preview feature (Prisma 7.10). The generated SQL is a standard PostgreSQL partial index.
5. Records holding graded work or history use `ON DELETE RESTRICT`; schools are deactivated, not deleted.

## Consequences

- Cross-school links are impossible at the database level (covered by integration tests).
- Queries must still filter by the caller's school; the database prevents bad links, not bad reads.
- `partialIndexes` is a Prisma preview feature. If a future Prisma version changes it, the index can be
  kept as raw SQL in a migration.
