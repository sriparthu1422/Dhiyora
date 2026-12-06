# Database

- PostgreSQL 18 (Docker, see `docker-compose.yml`), accessed through Prisma 7 with the `pg` driver adapter.
- Schema: [`prisma/schema.prisma`](../../prisma/schema.prisma). Migrations: [`prisma/migrations/`](../../prisma/migrations/).
- Prisma CLI configuration: [`apps/api/prisma.config.ts`](../../apps/api/prisma.config.ts) (reads the root `.env`).
- Generated client: `apps/api/src/generated/prisma/` (not committed; created by `pnpm install` / `pnpm db:generate`).
- Tenant isolation design: [ADR 0004](../decisions/0004-database-tenant-isolation.md).

## Databases

| Database       | Used by                                                                                  |
| -------------- | ---------------------------------------------------------------------------------------- |
| `dhiyora`      | Local development (`DATABASE_URL`)                                                       |
| `dhiyora_test` | Automated integration tests (`TEST_DATABASE_URL`), created by `docker/postgres/init.sql` |

The integration test run applies all migrations to `dhiyora_test` automatically and empties the tables
before each test.

## Commands

| Command                  | Purpose                                                             |
| ------------------------ | ------------------------------------------------------------------- |
| `pnpm db:migrate`        | Create and apply a migration after editing the schema (development) |
| `pnpm db:migrate:deploy` | Apply pending migrations (CI / deployment)                          |
| `pnpm db:seed`           | Synchronise roles and permissions; create the first platform admin  |
| `pnpm db:generate`       | Regenerate the Prisma client                                        |

`pnpm db:seed` is idempotent. Set `SEED_ADMIN_EMAIL` in `.env` to create the first platform administrator;
they sign in with Google using that email (Sprint 3).

## Entities (Layer 1)

| Area                                  | Entities                                                                   |
| ------------------------------------- | -------------------------------------------------------------------------- |
| Identity and access                   | User, ExternalAccount, Session, Role, Permission, RolePermission, UserRole |
| Schools and people                    | School, TeacherProfile, StudentProfile                                     |
| Classes                               | Class, Subject, Enrollment                                                 |
| Assessment                            | Assignment, Submission, Quiz, Question, QuizAttempt, Result                |
| Content and records                   | File, Attendance, Notification, AuditLog                                   |
| Onboarding (Sprint 4, owner-approved) | Invitation, AccessRequest                                                  |

`RolePermission` and `UserRole` are the join tables for the plan's Role and Permission entities.

```mermaid
erDiagram
  User ||--o{ ExternalAccount : "Google identity"
  User ||--o{ Session : has
  User ||--o{ UserRole : has
  Role ||--o{ UserRole : grants
  Role ||--o{ RolePermission : has
  Permission ||--o{ RolePermission : in
  School ||--o{ UserRole : scopes
  User ||--o{ TeacherProfile : is
  User ||--o{ StudentProfile : is
  School ||--o{ TeacherProfile : employs
  School ||--o{ StudentProfile : enrolls
  School ||--o{ Class : owns
  TeacherProfile ||--o{ Class : teaches
  Class ||--o{ Subject : has
  Class ||--o{ Enrollment : has
  StudentProfile ||--o{ Enrollment : has
  Class ||--o{ Assignment : has
  Assignment ||--o{ Submission : receives
  StudentProfile ||--o{ Submission : makes
  Class ||--o{ Quiz : has
  Quiz ||--o{ Question : contains
  Quiz ||--o{ QuizAttempt : receives
  StudentProfile ||--o{ QuizAttempt : makes
  Submission ||--o| Result : produces
  QuizAttempt ||--o| Result : produces
  Class ||--o{ Attendance : records
  StudentProfile ||--o{ Attendance : has
  Class ||--o{ File : "study materials"
  User ||--o{ Notification : receives
  User ||--o{ AuditLog : performs
```

## Entities (Layer 2, Sprint 13)

All eight classroom tables are created in Sprint 13 (ADR 0016); each carries `schoolId` with
composite foreign keys, like Layer 1.

| Area          | Entities                                                                   | Used from |
| ------------- | -------------------------------------------------------------------------- | --------- |
| Live sessions | LiveSession, LiveSessionParticipant, LiveSessionEvent                      | Sprint 13 |
| Chat          | ClassroomMessage                                                           | Sprint 15 |
| Whiteboard    | WhiteboardDocument, WhiteboardSnapshot, WhiteboardUpdate, WhiteboardClient | Sprint 17 |
| Recordings    | Recording, RecordingAccess                                                 | Sprint 19 |

```mermaid
erDiagram
  Class ||--o{ LiveSession : schedules
  TeacherProfile ||--o{ LiveSession : hosts
  LiveSession ||--o{ LiveSessionParticipant : has
  User ||--o{ LiveSessionParticipant : is
  LiveSession ||--o{ LiveSessionEvent : records
  LiveSession ||--o{ ClassroomMessage : has
  LiveSession ||--o{ WhiteboardDocument : has
  WhiteboardDocument ||--o{ WhiteboardSnapshot : saves
  LiveSession ||--o{ Recording : produces
  Recording ||--o{ RecordingAccess : grants
```

## Key rules enforced by the database

| Rule                                                                | Mechanism                                                                |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| A Google account links to only one user                             | Unique `(provider, providerSubject)`                                     |
| Unique user email, session token hash, class code, file storage key | Unique indexes                                                           |
| A platform-wide role is assigned once per user                      | Partial unique index on `UserRole` where `schoolId` is null              |
| One enrollment per student per class (no duplicates)                | Unique `(classId, studentId)`                                            |
| A removed subject keeps its study materials (Sprint 7)              | `File.subjectId` `ON DELETE SET NULL`                                    |
| Deleted materials stay for the audit history (Sprint 7)             | Soft delete: `File.deletedAt`; the stored object is removed              |
| One pending invitation per class and email (Sprint 6)               | Partial unique index on `Invitation` where pending and `classId` is set  |
| One submission per student per assignment                           | Unique `(assignmentId, studentId)`                                       |
| A late hand-in stays marked late after grading (Sprint 8)           | `Submission.late`, set by the API from its own clock                     |
| Quiz attempts numbered uniquely per student                         | Unique `(quizId, studentId, attemptNumber)`                              |
| One quiz attempt in progress per student (Sprint 9)                 | Partial unique index `QuizAttempt_one_in_progress_key`                   |
| One attendance record per student, class and date                   | Unique `(classId, studentId, date)`                                      |
| One notification per user and subject (Sprint 10)                   | Unique `(userId, dedupeKey)`                                             |
| One live session per class at a time (Sprint 13)                    | Partial unique index `LiveSession_one_live_per_class_key` (status LIVE)  |
| One participant record per person per live session (Sprint 13)      | Unique `(liveSessionId, userId)`                                         |
| A LiveKit webhook event is recorded once (Sprint 13)                | Unique `LiveSessionEvent.externalId`                                     |
| One LiveKit room per live session (Sprint 13)                       | Unique `LiveSession.roomName` (`dhiyora-<id>`)                           |
| Records cannot link across schools                                  | Composite foreign keys including `schoolId` (ADR 0004)                   |
| Graded work and history cannot be deleted by accident               | `ON DELETE RESTRICT` on classes, assignments, quizzes, attempts, results |
| Sessions and Google links go with their user                        | `ON DELETE CASCADE`                                                      |
| Draft quiz questions go with their quiz                             | `ON DELETE CASCADE` (blocked once attempts exist)                        |
| Audit history survives deletion of its actor                        | `ON DELETE SET NULL` on `AuditLog.actorId`                               |

Marks use `DECIMAL(7,2)` so fractional marks are stored exactly. Sprint 8 writes a `Result` row when
the teacher returns graded work (ADR 0010). Correct quiz answers are stored in
`Question.correctAnswer` and are never sent to students before the quiz closes (enforced by the API,
ADR 0011). Sprint 9 writes a `Result` row for every graded quiz attempt; the best one counts, and
`QuizAttempt.questionMarks` keeps the marks per question, including teacher changes to short answers.

Sprint 10 (ADR 0012) adds `School.timezone` (IANA name, default `Asia/Kolkata`): attendance dates
are calendar days in the school's time zone. `Notification.dedupeKey` names what a notification is
about (e.g. `assignment.published:<id>`), so retried background jobs never send it twice. Indexes
`Attendance(classId, date)` and `Notification(userId, createdAt)` serve a class's day and a user's
newest notifications.

Sprint 11 (ADR 0013) adds `School.defaultJoinRequiresApproval` (default `true`), the starting
choice for "approve students before they join" when a class is created, and the index
`AuditLog(createdAt)` for the platform-wide audit log, newest first.

Sprint 12 (ADR 0015) gives `User.name`, `School.name`, `Class.name` and `Subject.name` the built-in
ICU root collation `und-x-icu`, so names sort alphabetically whatever their case, the same on every
server. It is deterministic: equality, unique constraints and searches are unchanged. Prisma does not
track column collations, so `schema.prisma` does not show it. Backups are tested with
`pnpm db:backup-drill` ([procedure](../testing/backup-and-restore.md)).

Sprint 13 (ADR 0016) records each live session's times, status and end reason (`HOST_ENDED` or
`ROOM_EMPTY`). `LiveSessionParticipant` keeps first join, number of joins and seconds in the room
from LiveKit's signed webhook, for live attendance in Sprint 20. `recordingEnabled` is stored but
nothing records before Sprint 19.

Sprint 15 (ADR 0018, migration `20261214090000_classroom_chat`) adds
`LiveSession.studentChatEnabled` (default on), the teacher's switch for student chat. Chat messages
are saved in `ClassroomMessage` before they are sent into the room, so the history never depends on
the live connection. A message the teacher removes keeps its row (`deletedAt`, `deletedById`); the
API no longer returns its text.

Sprint 16 (ADR 0019, migration `20261220090000_classroom_controls`) adds the classroom controls to
`LiveSessionParticipant`: `handRaisedAt`; what the teacher lets the student use
(`microphoneAllowed`, `cameraAllowed`, `chatAllowed`, all on by default, and `screenShareAllowed`,
off by default); and `blockedAt` / `blockedById` for a student the teacher removed from the session
(they can't join it again until let back in). `LiveSessionEventType` gains `HAND_RAISED`,
`HAND_LOWERED`, `PARTICIPANT_MUTED`, `PERMISSIONS_CHANGED` and `PARTICIPANT_READMITTED`. The
teacher may act before LiveKit reports a student, so the API creates the participant row when
needed.

Sprint 17 (ADR 0020, migration `20261221090000_whiteboard`) adds the whiteboard. `WhiteboardDocument`
is now one per session (`@@unique([liveSessionId, schoolId])`) and holds the folded Yjs board (`state`), its
`epoch` (raised when a saved copy is brought back) and `seq` (the last change folded in). Each accepted change
is a `WhiteboardUpdate` row (`documentId`, `seq`, `data`, `userId`), folded into the board after 200 rows or
512 KB and when the class ends. `WhiteboardClient` records which account owns each Yjs client ID, so a student
can't write as someone else's browser. Saved copies are `WhiteboardSnapshot` rows (automatic ones, saved at
the end of the class, have no `createdById`). `LiveSession.studentsCanDraw` and
`LiveSessionParticipant.whiteboardAllowed` (both off by default) say which students may draw. `FilePurpose`
gains `WHITEBOARD_IMAGE`; `LiveSessionEventType` gains `WHITEBOARD_SETTINGS_CHANGED`, `WHITEBOARD_SAVED` and
`WHITEBOARD_RESTORED`. All whiteboard rows carry `schoolId`.

## Roles and permissions

Defined in [`apps/api/src/database/permission-catalogue.ts`](../../apps/api/src/database/permission-catalogue.ts)
and synchronised by the seed: **ADMIN** (11 permissions), **TEACHER** (13), **STUDENT** (8).
A role assignment with a `schoolId` applies to that school only; the platform administrator's
ADMIN role has no `schoolId`. Enforcement in the API is added in Sprint 4.
