# API

Base path: `/api`. The browser calls the API through the web origin (`http://localhost:3000/api/...`).
Contracts are defined in `packages/types` and validated with schemas in `packages/validation`.

## Conventions

- **Authentication:** every endpoint requires a valid session cookie unless marked _Public_ below.
  Missing or invalid sessions return `401`.
- **CSRF:** every `POST`/`PUT`/`PATCH`/`DELETE` (except the signed LiveKit webhook) must send the `X-CSRF-Token` header matching the
  `dhiyora_csrf` cookie (get one from `GET /api/auth/csrf`). Requests from another `Origin` are rejected.
  Failures return `403`.
- **Rate limits:** `429` when exceeded.
  - **Per client address:** every request (`RATE_LIMIT_PER_MINUTE`, default 300/min) and sign-in
    (10/min). The address is the one that connected, unless `TRUST_PROXY` names a proxy (ADR 0014).
  - **Per signed-in account:** the stricter limits listed with each route (joining by code, uploads,
    exports, attendance, account actions, quiz answers, notifications, live class joins), so people sharing one
    address do not share them (ADR 0015).
- **Errors:** `{ "statusCode": number, "message": string, "error"?: string }`.
- Design: [ADR 0005](../decisions/0005-authentication-sessions-csrf.md).

## `GET /api/health` — Public

| Status | Meaning                                               |
| ------ | ----------------------------------------------------- |
| `200`  | All checks up                                         |
| `503`  | At least one dependency is down (body still returned) |

```json
{
  "status": "ok",
  "service": "dhiyora-api",
  "checks": { "database": "up", "redis": "up" },
  "timestamp": "2026-11-28T10:00:00.000Z"
}
```

`redis` (Sprint 10) is the background-job store; while it is down the API still serves requests and
notifications wait. Error details are logged server-side and never returned. Contract:
`HealthResponse`.

## Authentication

### `GET /api/auth/csrf` — Public

Sets the readable `dhiyora_csrf` cookie (SameSite=Strict) and returns `{ "csrfToken": string }`.

### `POST /api/auth/google` — Public, CSRF, 10/min

Body `{ "credential": "<Google ID token>" }`. On success sets the `dhiyora_session` cookie and returns
`{ "user": AuthUser }`.

| Status | Meaning                                                                             |
| ------ | ----------------------------------------------------------------------------------- |
| `200`  | Signed in                                                                           |
| `400`  | Malformed body                                                                      |
| `401`  | Invalid Google credential (bad signature, expired, wrong audience)                  |
| `403`  | Email not verified by Google, or the email belongs to another linked Google account |
| `429`  | Too many sign-in attempts                                                           |

### `GET /api/auth/me`

Returns `{ "user": AuthUser }`:

```json
{
  "user": {
    "id": "cm…",
    "email": "teacher@school.test",
    "name": "Asha Teacher",
    "avatarUrl": "https://…",
    "status": "ACTIVE",
    "roles": [{ "role": "TEACHER", "schoolId": "cm…" }]
  }
}
```

`roles` is empty until the user is given access (Sprint 4). A platform-wide role has `schoolId: null`.

### `POST /api/auth/logout` — CSRF

Revokes the current session and clears the cookie. `204 No Content`.

### `POST /api/auth/test-login` — Public, CSRF, automated tests only

Body `{ "email": string, "name": string, "subject"?: string }`. Behaves like a Google sign-in for a
verified identity. Returns `404` unless `AUTH_TEST_MODE=true`; never available in production.

## Access control (Sprint 4)

Every endpoint below requires a session. Endpoints under `/schools/:schoolId/...` additionally require the
listed permission **in that school** (the platform administrator holds the ADMIN permissions in every
school). Missing permission → `403`. Suspended accounts are refused (`403`) and their session is ended.
Design: [ADR 0006](../decisions/0006-access-control-and-onboarding.md).

### Your access and profile

| Method and path         | Purpose                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/me/access`    | `{ memberships: [{ schoolId, schoolName, roles, permissions }] }` (platform-wide first)                                               |
| `GET /api/me/profile`   | `{ profile }`: name, email, avatar, teacher and student profiles                                                                      |
| `PATCH /api/me/profile` | Body `{ name?, teacherProfile?: { schoolId, title?, bio? } }` — `400` if invalid or empty, `404` for a teacher profile you don't have |

### Invitations

| Method and path                                      | Permission                                     | Purpose                                                                                                                            |
| ---------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/schools/:schoolId/invitations`            | `teacher.manage` (+ `user.manage` for `ADMIN`) | Body `{ email, role: "TEACHER" \| "ADMIN" }` → `201` invitation. `409` duplicate pending or already a member; `404` unknown school |
| `GET /api/schools/:schoolId/invitations`             | `teacher.manage`                               | `{ invitations }` for the school                                                                                                   |
| `POST /api/schools/:schoolId/invitations/:id/revoke` | `teacher.manage`                               | `204`; `409` if not pending                                                                                                        |
| `GET /api/me/invitations`                            | —                                              | Pending, unexpired invitations for your Google-verified email                                                                      |
| `POST /api/me/invitations/:id/accept`                | —                                              | `204`; grants the role and profile. `404` not yours, `409` already answered/revoked, `410` expired                                 |
| `POST /api/me/invitations/:id/decline`               | —                                              | `204`                                                                                                                              |

Invitations expire after 14 days. No email is sent: tell the person to sign in with the invited address.

### Teacher access requests

| Method and path                                           | Permission       | Purpose                                                                                                 |
| --------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------- |
| `POST /api/access-requests`                               | —                | Body `{ schoolCode, message? }` → `201`. `404` unknown code, `409` pending already or already a teacher |
| `GET /api/me/access-requests`                             | —                | `{ requests }` you made                                                                                 |
| `GET /api/schools/:schoolId/access-requests?status=`      | `teacher.manage` | `{ requests }` for the school                                                                           |
| `POST /api/schools/:schoolId/access-requests/:id/approve` | `teacher.manage` | Grants TEACHER + profile. `404` if not this school's request, `409` if decided                          |
| `POST /api/schools/:schoolId/access-requests/:id/reject`  | `teacher.manage` |                                                                                                         |

Role grants, invitation and request decisions are recorded in the audit log.

## Schools and classes (Sprint 6)

Design: [ADR 0008](../decisions/0008-school-and-class-management.md). Endpoints under `/classes/:classId`
check access to that class on the server: a user who may not see the class gets `404 Class not found`
(also for classes of another school); changing an archived class returns `409`.

### Schools

| Method and path                       | Permission                  | Purpose                                                                                 |
| ------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------- |
| `POST /api/schools`                   | platform administrator only | Body `{ name, code }` → `201` school. `403` for school administrators, `409` code taken |
| `GET /api/schools`                    | `school.manage`             | `{ schools }` you administer, with teacher, student and class counts                    |
| `GET /api/schools/:schoolId/teachers` | `teacher.manage`            | `{ teachers }` of the school                                                            |
| `POST /api/schools/:schoolId/classes` | `class.create`              | Body `{ name, description?, joinRequiresApproval? }` → `201 { class }`                  |
| `GET /api/schools/:schoolId/classes`  | `class.manage`              | `{ classes }` of the school (read-only for administrators)                              |

### Classes

| Method and path                                                 | Who                     | Purpose                                                                                             |
| --------------------------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------- |
| `GET /api/me/teaching-classes`                                  | teacher                 | `{ classes }` you teach                                                                             |
| `GET /api/classes/:classId`                                     | teacher, admin, student | `{ class }`; `manage` (code, expiry, approval setting, counts) is `null` for students               |
| `PATCH /api/classes/:classId`                                   | class teacher           | Body `{ name?, description?, joinRequiresApproval?, codeExpiresAt? }`; expiry must be in the future |
| `POST /api/classes/:classId/archive` · `/restore`               | class teacher           | `200 { class }`                                                                                     |
| `POST /api/classes/:classId/code/rotate`                        | class teacher           | `200 { class }` with a new code; the old code stops working                                         |
| `POST /api/classes/:classId/subjects`                           | class teacher           | Body `{ name }` → `201`; `409` duplicate name                                                       |
| `PATCH` · `DELETE /api/classes/:classId/subjects/:subjectId`    | class teacher           | Rename (`409` duplicate) · remove (`204`)                                                           |
| `GET /api/classes/:classId/enrollments?status=`                 | class teacher, admin    | `{ enrollments }`                                                                                   |
| `POST /api/classes/:classId/enrollments/:id/approve`            | class teacher           | `204`; grants the STUDENT role if needed. `409` if decided, `410` if expired                        |
| `POST /api/classes/:classId/enrollments/:id/reject` · `/remove` | class teacher           | `204`                                                                                               |
| `POST /api/classes/:classId/invitations`                        | class teacher           | Body `{ email }` → `201`; `409` already pending or already enrolled                                 |
| `GET /api/classes/:classId/invitations`                         | class teacher           | `{ invitations }` pending for the class                                                             |
| `POST /api/classes/:classId/invitations/:id/revoke`             | class teacher           | `204`                                                                                               |

### Joining (students)

| Method and path              | Purpose                                                                                                                                                                                   |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/enrollments/join` | Body `{ code }` (any case, spaces and hyphens allowed) → `201 { enrollment }` (`ACTIVE` or `PENDING`). `404` invalid code, `409` already enrolled or waiting, `429` after 10 attempts/min |
| `GET /api/me/enrollments`    | `{ enrollments }`: your classes and requests (stale requests show as `EXPIRED` after 14 days)                                                                                             |

Accepting a class invitation (`POST /api/me/invitations/:id/accept`) enrolls you in the class; `409` if
the class is archived.

## Study materials (Sprint 7)

Design: [ADR 0009](../decisions/0009-study-materials-and-file-storage.md). Class access rules as above
(other schools and non-members get `404`).

| Method and path                                    | Who                          | Purpose                                                                                                                                                                                                                                        |
| -------------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/classes/:classId/materials`             | class teacher, 30/min        | Multipart: `file` plus `title`, `description?`, `subjectId?`, `published?`, `downloadable?` ("true"/"false") → `201 { material }`. `400` invalid form, `413` too large, `415` type not allowed or content does not match, `409` archived class |
| `GET /api/classes/:classId/materials`              | teacher, admin, student      | `{ materials }`: everything for staff, published only for students                                                                                                                                                                             |
| `PATCH /api/classes/:classId/materials/:id`        | class teacher                | Body `{ title?, description?, subjectId?, downloadable?, published? }` → `{ material }`                                                                                                                                                        |
| `DELETE /api/classes/:classId/materials/:id`       | class teacher                | `204`; removes the stored file, keeps the record for the audit log                                                                                                                                                                             |
| `GET /api/classes/:classId/materials/:id/view`     | teacher, admin, student      | `302` to a 5-minute link that shows the file (PDF, images, video; other types download)                                                                                                                                                        |
| `GET /api/classes/:classId/materials/:id/download` | teacher, admin, student      | `302` to a 5-minute download link; `403` for students when download is not allowed                                                                                                                                                             |
| `GET /api/me/teaching-materials`                   | teacher                      | `{ materials }` in the classes you teach, each with `class`                                                                                                                                                                                    |
| `GET /api/me/materials`                            | student                      | `{ materials }`: published materials of your active classes                                                                                                                                                                                    |
| `GET /api/files/local/:token`                      | _Public_ (local driver only) | Serves a file for a signed local link; `404` if invalid or expired, or with the `gcs` driver                                                                                                                                                   |

## Assignments and submissions (Sprint 8)

Design: [ADR 0010](../decisions/0010-assignments-and-submissions.md). Class access rules as above
(other schools and non-members get `404`). Students see published assignments only.

| Method and path                                                             | Who                      | Purpose                                                                                                                                                                                                      |
| --------------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/classes/:classId/assignments`                                     | teacher, admin, student  | `{ viewerRole, assignments }`: all with counts for staff; published with your status for students                                                                                                            |
| `POST /api/classes/:classId/assignments`                                    | class teacher            | Body `{ title, instructions?, subjectId?, dueAt?, maxMarks, acceptLateSubmissions? }` → `201 { assignment }` (draft). `400` invalid or past due date, `409` archived class                                   |
| `GET /api/classes/:classId/assignments/:id`                                 | teacher, admin, student  | `{ assignment }` with files; staff get `counts`, students get `mySubmission` (marks hidden until returned) and `closed`                                                                                      |
| `PATCH /api/classes/:classId/assignments/:id`                               | class teacher            | Same fields, all optional → `{ assignment }`. `409` when changing maximum marks after work has marks                                                                                                         |
| `POST /api/classes/:classId/assignments/:id/publish`                        | class teacher            | → `{ assignment }`. `409` when the due date has passed                                                                                                                                                       |
| `POST /api/classes/:classId/assignments/:id/unpublish`                      | class teacher            | → `{ assignment }` (draft). `409` once work has been handed in                                                                                                                                               |
| `DELETE /api/classes/:classId/assignments/:id`                              | class teacher            | `204`; drafts only (`409` otherwise); removes their files                                                                                                                                                    |
| `POST /api/classes/:classId/assignments/:id/attachments`                    | class teacher, 30/min    | Multipart `file` → `201 { file }`. At most 5 (`409`); `413`/`415` as for materials (no video)                                                                                                                |
| `DELETE /api/classes/:classId/assignments/:id/attachments/:fileId`          | class teacher            | `204`; removes the stored file                                                                                                                                                                               |
| `GET /api/classes/:classId/assignments/:id/files/:fileId/view`              | see ADR 0010             | `302` to a 5-minute link that shows the file (PDF, images; other types download)                                                                                                                             |
| `GET /api/classes/:classId/assignments/:id/files/:fileId/download`          | see ADR 0010             | `302` to a 5-minute download link. Hand-in files: the student, the class teacher and admins only                                                                                                             |
| `POST /api/classes/:classId/assignments/:id/submission`                     | enrolled student, 30/min | Multipart: `textAnswer?`, `keepFileIds?` (repeatable), up to 5 `files` → `200 { submission }`. `400` empty or too many files, `409` closed, under review or archived class, `403` not a student of the class |
| `GET /api/classes/:classId/assignments/:id/submissions`                     | class teacher, admin     | `{ assignment, rows }`: every enrolled student (with or without work) and anyone who handed in and left                                                                                                      |
| `GET /api/classes/:classId/assignments/:id/submissions/:submissionId`       | class teacher, admin     | `{ submission }` with answer and files                                                                                                                                                                       |
| `PUT /api/classes/:classId/assignments/:id/submissions/:submissionId/grade` | class teacher            | Body `{ marks, feedback, returnToStudent }` → `{ submission }`. `400` marks out of range or missing, `409` already returned (return again) or changed meanwhile                                              |
| `GET /api/me/teaching-assignments`                                          | teacher                  | `{ assignments }` in the classes you teach, with counts                                                                                                                                                      |
| `GET /api/me/assignments`                                                   | student                  | `{ assignments }`: published assignments of your active classes, with your status                                                                                                                            |

## Quizzes (Sprint 9)

Design: [ADR 0011](../decisions/0011-quizzes-and-results.md). Class access rules as above (other
schools and non-members get `404`; archived classes `409`). Students see published quizzes only and
never receive correct answers before the quiz closes.

| Endpoint                                                                | Who                               | Notes                                                                                                                                                   |
| ----------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/classes/:classId/quizzes`                                     | teacher, admin, student           | `{ viewerRole, quizzes }`: all with counts for staff; published with your progress for students                                                         |
| `POST /api/classes/:classId/quizzes`                                    | class teacher                     | Body `{ title, description?, timeLimitMinutes?, maxAttempts?, opensAt?, closesAt? }` → `201 { quiz }` (draft)                                           |
| `GET /api/classes/:classId/quizzes/:quizId`                             | teacher, admin, student           | `{ quiz }`: staff get questions with answers and counts; students get `mine` (attempts, best score, `canStart`)                                         |
| `PATCH /api/classes/:classId/quizzes/:quizId`                           | class teacher                     | Same fields, optional → `{ quiz }`. After publishing only title, description and a future `closesAt` (`409` otherwise)                                  |
| `POST /api/classes/:classId/quizzes/:quizId/publish`                    | class teacher                     | → `{ quiz }`. `409` without questions or a future closing time                                                                                          |
| `POST /api/classes/:classId/quizzes/:quizId/unpublish`                  | class teacher                     | → `{ quiz }` (draft). `409` once anyone has started                                                                                                     |
| `DELETE /api/classes/:classId/quizzes/:quizId`                          | class teacher                     | `204`; drafts only                                                                                                                                      |
| `POST /api/classes/:classId/quizzes/:quizId/questions`                  | class teacher                     | Question input (by `type`) → `201 { quiz }`. Drafts only; at most 100                                                                                   |
| `PUT /api/classes/:classId/quizzes/:quizId/questions/:questionId`       | class teacher                     | → `{ quiz }`. Drafts only                                                                                                                               |
| `DELETE /api/classes/:classId/quizzes/:quizId/questions/:questionId`    | class teacher                     | → `{ quiz }`. Drafts only                                                                                                                               |
| `POST /api/classes/:classId/quizzes/:quizId/questions/:questionId/move` | class teacher                     | Body `{ direction: 'up' or 'down' }` → `{ quiz }`                                                                                                       |
| `POST /api/classes/:classId/quizzes/:quizId/attempts`                   | enrolled student                  | → `201 { attempt }` with `deadlineAt` and `serverNow`. `409` closed, not open yet, no attempts left or one in progress                                  |
| `PUT /api/classes/:classId/quizzes/:quizId/attempts/:attemptId/answers` | the student, 120/min              | Body `{ answers: { [questionId]: string, boolean or null } }` (merged; `null` clears) → `{ attempt }`. `409` time is up (the attempt is then submitted) |
| `POST /api/classes/:classId/quizzes/:quizId/attempts/:attemptId/submit` | the student                       | Body `{ answers }` (last changes, may be `{}`) → `{ attempt }` with the score. Marked on the server                                                     |
| `GET /api/classes/:classId/quizzes/:quizId/attempts`                    | class teacher, admin              | `{ quiz, rows }`: every student with attempts and best score                                                                                            |
| `GET /api/classes/:classId/quizzes/:quizId/attempts/:attemptId`         | the student; class teacher, admin | Student: `{ attempt }` (review only after closing). Staff: answers and per-question marks                                                               |
| `PUT /api/classes/:classId/quizzes/:quizId/attempts/:attemptId/marks`   | class teacher                     | Body `{ marks: { [questionId]: number } }`, short answers only → `{ attempt }`. `409` changed meanwhile                                                 |
| `GET /api/me/teaching-quizzes`                                          | teacher                           | Quizzes in the classes you teach, with counts                                                                                                           |
| `GET /api/me/quizzes`                                                   | student                           | Published quizzes of your active classes, with your progress                                                                                            |

## Results (Sprint 9)

| Endpoint                            | Who                  | Notes                                                                                                       |
| ----------------------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------- |
| `GET /api/classes/:classId/results` | class teacher, admin | `{ class, items, rows }`: published assignments and quizzes × students; returned marks and best quiz scores |
| `GET /api/me/results`               | student              | `{ classes }`: your returned assignment marks and best quiz scores per active class                         |

## Attendance (Sprint 10)

Dates are `YYYY-MM-DD` in the school's time zone (`School.timezone`, default `Asia/Kolkata`). Future
dates are rejected (`400`). Anyone outside the class or school gets `404`; archived classes are
read-only (`409`).

| Endpoint                                               | Who                         | Notes                                                                                                                       |
| ------------------------------------------------------ | --------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/classes/:classId/attendance?date=`           | class teacher, admin (view) | Marking sheet for a day (default today): `{ class, date, today, timezone, marked, updatedAt, canMark, rows }`               |
| `PUT /api/classes/:classId/attendance/:date`           | class teacher               | `{ records: [{ studentId, status, note? }] }` for current students; returns the sheet; 60/minute; audited with before/after |
| `GET /api/classes/:classId/attendance/summary?from&to` | class teacher, admin        | Totals and rate per student over at most 366 days; `daysMarked`                                                             |
| `GET /api/classes/:classId/attendance/export?from&to`  | class teacher               | `text/csv` download (Date, Student, Email, Status, Note), formula-safe; 20/minute; audited                                  |
| `GET /api/me/attendance`                               | student                     | `{ classes }`: your own records (newest first) and totals per active class                                                  |

Statuses: `PRESENT`, `ABSENT`, `LATE`, `EXCUSED`. Rate = (present + late) ÷ (present + late +
absent); excused days are left out.

## Notifications (Sprint 10)

Your own in-app notifications only; another user's notification is `404`. They are sent by
background jobs (BullMQ on Redis) after the change is saved: assignment published, assignment due
within 24 hours (students who have not handed in), quiz published, work returned.

| Endpoint                              | Notes                                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------------- |
| `GET /api/notifications?before&limit` | `{ notifications, nextCursor, unreadCount }`, newest first; `limit` 1–50 (default 20) |
| `GET /api/notifications/unread-count` | `{ count }` (the bell polls it every 60 seconds)                                      |
| `POST /api/notifications/:id/read`    | `{ notification }`; marking again keeps the first read time; 120/minute               |
| `POST /api/notifications/read-all`    | `{ updated }`; 120/minute                                                             |

Each notification has `type`, `title`, `message`, `link` (a student page), `dueAt`, `createdAt` and
`readAt`; the text is built on the server.

## Admin dashboard (Sprint 11)

Administrators only (ADR 0013). Routes under `/schools/:schoolId` need the permission in that school
(`403` otherwise); a person or audit entry outside your schools is `404`. Lists page with
`?page=` (25 per page) and return `{ total, page, pageSize }`.

| Endpoint                                                         | Permission           | Notes                                                                                                                             |
| ---------------------------------------------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/schools/:schoolId/overview`                            | `report.view`        | Counts, waiting requests, attendance over the last 30 days, 5 latest audit entries (with `audit.view`)                            |
| `GET /api/schools/:schoolId/users?q&role&status&page`            | `user.manage`        | People with a role in the school, their roles there, and `actions` (suspend, reactivate, remove)                                  |
| `GET /api/users?q&role&status&page`                              | platform admin       | Every account                                                                                                                     |
| `POST /api/users/:userId/suspend`                                | `user.suspend`       | `{ reason }` (3–500); ends all sessions; S11-2 rules; 30/minute; audited                                                          |
| `POST /api/users/:userId/reactivate`                             | `user.suspend`       | 30/minute; audited                                                                                                                |
| `POST /api/schools/:schoolId/users/:userId/remove-role`          | `user.manage`        | `{ role }`; S11-3 rules (`409` with a reason); `{ role, endedEnrollments }`; 30/minute; audited                                   |
| `GET /api/schools/:schoolId/students?q&page`                     | `student.manage`     | Students with active classes and last-30-days attendance                                                                          |
| `GET /api/schools/:schoolId/reports/attendance?from&to`          | `report.view`        | Up to 366 days: school totals, per class, 10 lowest student rates                                                                 |
| `GET /api/schools/:schoolId/reports/attendance/export?from&to`   | `report.view`        | CSV (Class, Teacher, Student, Email, Present, Late, Absent, Excused, Attendance %); 20/minute; audited                            |
| `GET /api/schools/:schoolId/reports/results?from&to`             | `report.view`        | Per class: graded items, average, students' averages (results visible in the period)                                              |
| `GET /api/schools/:schoolId/reports/results/export?from&to`      | `report.view`        | CSV (Class, Teacher, Student, Email, Graded items, Marks, Out of, Average %); 20/minute; audited                                  |
| `GET /api/classes/:classId/results/export`                       | class teacher, admin | CSV: one row per student, one column per item, average; 20/minute; audited                                                        |
| `GET /api/schools/:schoolId/settings`                            | `settings.manage`    | `{ settings }`: name, code, status, timezone, defaultJoinRequiresApproval                                                         |
| `PATCH /api/schools/:schoolId/settings`                          | `settings.manage`    | Any of `{ name, timezone, defaultJoinRequiresApproval }`; code and status are read-only; audited with before/after                |
| `GET /api/audit-logs?schoolId&action&actor&from&to&before&limit` | `audit.view`         | `{ entries, nextCursor }`, newest first; `action` matches the start of the action; your schools only (all for the platform admin) |

CSV downloads are `text/csv` with `Cache-Control: private, no-store`; cells that a spreadsheet would
run as a formula get a leading apostrophe. `GET /api/me/access` memberships now include
`defaultJoinRequiresApproval`.

## Live classes (Sprint 13)

Live classes of an existing class (ADR 0016). Anyone who is not the class's teacher, a school
administrator or an actively enrolled student gets `404`. Without LiveKit settings, scheduling,
changing, starting and joining return `503` ("Live classes are not set up on this server yet."), and
lists return `enabled: false`; cancelling and ending still work.

| Endpoint                                    | Who                                    | Notes                                                                                                               |
| ------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `POST /api/classes/:classId/live-sessions`  | class teacher                          | `{ title, description?, scheduledStartAt, durationMinutes }` (5–240); not in the past; `201` `{ session }`; audited |
| `GET /api/live-sessions?classId`            | teacher, admin, student                | `{ enabled, live, upcoming, past }` for the classes you may see                                                     |
| `GET /api/live-sessions/:sessionId`         | teacher, admin, student                | `{ session }`: phase, `actions`; teachers and admins also get `participants`                                        |
| `PATCH /api/live-sessions/:sessionId`       | class teacher                          | Any of the schedule fields; only while scheduled (`409`); audited                                                   |
| `POST /api/live-sessions/:sessionId/cancel` | class teacher                          | Only while scheduled (`409`); audited                                                                               |
| `POST /api/live-sessions/:sessionId/start`  | class teacher                          | From 15 minutes before the start until the scheduled end; opens the LiveKit room; one live per class (`409`)        |
| `POST /api/live-sessions/:sessionId/end`    | class teacher                          | Closes the room, disconnecting everyone; audited                                                                    |
| `POST /api/live-sessions/:sessionId/join`   | class teacher, active enrolled student | Only while live (`409`); `{ url, token, expiresAt, role, identity }`; 30/minute per account                         |
| `POST /api/live/webhook`                    | _Public_ — LiveKit only                | Signed by LiveKit (`401` otherwise), no CSRF; `204`; each event recorded once                                       |

Phases: `upcoming`, `ready` (can be started), `live`, `ended`, `cancelled`, `missed` (never started).
The room pass (`token`) is valid for 10 minutes for connecting, works for that one room only, and
never grants room administration or recording. Joins reported by the webhook are checked again, and
people who lost access are removed from the room.

## Classroom chat (Sprint 15)

Chat of one live session (ADR 0018). Access is the session's own: anyone who can't see the session
gets `404`. Messages are saved first, then the API sends them into the LiveKit room on the topic
`dhiyora.chat` (`{ type: 'message' | 'removed' | 'settings', … }`); browsers accept chat only from
the server, never from another participant.

| Endpoint                                                   | Who                                    | Notes                                                                                                                                                   |
| ---------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/live-sessions/:sessionId/messages`               | teacher, admin (read only), student    | `{ messages, studentChatEnabled, canSend, canModerate }`; the latest 500, oldest first; removed text is `null`                                          |
| `POST /api/live-sessions/:sessionId/messages`              | class teacher, active enrolled student | `{ body }`: plain text, 1–1,000 characters; only while live (`409`); students not while chat is off (`403`); 20/minute per account; `201` `{ message }` |
| `DELETE /api/live-sessions/:sessionId/messages/:messageId` | class teacher                          | `204`; shown as "Removed by the teacher"; audited (`live.chat.remove`)                                                                                  |
| `PATCH /api/live-sessions/:sessionId/chat`                 | class teacher                          | `{ studentChatEnabled }`; while scheduled or live (`409` after); audited (`live.chat.settings`)                                                         |

School administrators get `403` when writing, removing or switching chat.

## Classroom controls (Sprint 16)

The teacher's controls of one live session (ADR 0019). Access is the session's own (`404` for anyone
who can't see it). Every control is enforced by LiveKit (room permissions, server-side mutes,
disconnecting) or by the API (joining, chat), never only by the page. Changes are saved, then sent
into the room on the topic `dhiyora.controls`, only to the teacher (`{ type: 'student' }`) and the
student concerned (`{ type: 'access' | 'muted' }`). Teacher actions work only while the class is
live (`409` otherwise), on actively enrolled students of the class (`404` for anyone else), and
answer `503` without changing anything if LiveKit can't be reached.

| Endpoint                                                          | Who                     | Notes                                                                                                                                                 |
| ----------------------------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/live-sessions/:sessionId/controls`                      | teacher, admin, student | `{ canControl, me, students }`: students get only `me`; the teacher (and administrators, read only) get `students`                                    |
| `PUT /api/live-sessions/:sessionId/hand`                          | active enrolled student | `{ raised }`; LIVE-08; 20/minute per account; `{ me }`                                                                                                |
| `DELETE /api/live-sessions/:sessionId/participants/:userId/hand`  | class teacher           | Lowers a student's hand; `{ student }`                                                                                                                |
| `POST /api/live-sessions/:sessionId/participants/:userId/mute`    | class teacher           | `{ source: 'microphone' \| 'camera' }`; LIVE-09: muted on the server, the student may turn it on again (D1); `204`                                    |
| `POST /api/live-sessions/:sessionId/mute-all`                     | class teacher           | Every student's microphone; `{ muted }` (how many were on)                                                                                            |
| `PATCH /api/live-sessions/:sessionId/participants/:userId`        | class teacher           | Any of `{ microphoneAllowed, cameraAllowed, screenShareAllowed, chatAllowed }`; one screen sharer at a time (D2); audited (`live.participant.access`) |
| `POST /api/live-sessions/:sessionId/participants/:userId/remove`  | class teacher           | Disconnects the student and keeps them out of this session (D3); audited (`live.participant.remove`)                                                  |
| `POST /api/live-sessions/:sessionId/participants/:userId/readmit` | class teacher           | Lets a removed student join again; audited (`live.participant.readmit`)                                                                               |

Teacher actions are limited to 120 a minute per account. Students and school administrators get
`403` for the teacher's actions.

Also changed in Sprint 16:

- `POST /api/live-sessions/:sessionId/join`: a student the teacher removed gets `403`; a student's
  room pass carries only what the teacher allows them to publish.
- `POST /api/live-sessions/:sessionId/messages`: `403` "The teacher has turned off chat for you."
  for a student whose chat is off; `GET …/messages` adds `mutedForYou`.

## Whiteboard (Sprint 17)

One board per live session (ADR 0020). Access is the session's own (`404` for anyone who can't see
it). Changes are Yjs updates, sent as raw bytes with the content type
`application/x-dhiyora-whiteboard-update` (anything else is `415`). The API checks each one, saves
it, and sends it into the LiveKit room on the topic `dhiyora.whiteboard` as
`{ type: 'update' | 'fetch' | 'reset' | 'settings' }`, only from the server.

| Endpoint                                                              | Who                     | Notes                                                                                                                                                                     |
| --------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/live-sessions/:sessionId/whiteboard`                        | teacher, admin, student | `{ board: { epoch, update, canDraw, drawRefusal, canManage, studentsCanDraw, live, myClientIds } }`; `?since=` (base64 state vector) returns only what is missing (WB-05) |
| `POST /api/live-sessions/:sessionId/whiteboard/updates?epoch=`        | who may draw (D3)       | Raw bytes, up to 256 KB; `204`. `403` not allowed or not your item (D4); `409` old epoch or out of sync; `413` too large; 900/minute per account, no per-address limit    |
| `PATCH /api/live-sessions/:sessionId/whiteboard`                      | class teacher           | `{ studentsCanDraw }` ("Everyone can draw"), answers `{ studentsCanDraw }`; audited (`live.whiteboard.settings`)                                                          |
| `GET /api/live-sessions/:sessionId/whiteboard/snapshots`              | class teacher           | Saved copies: `{ snapshots: [{ id, createdAt, createdByName, automatic, sizeBytes }] }`                                                                                   |
| `POST /api/live-sessions/:sessionId/whiteboard/snapshots`             | class teacher           | Save a copy (up to 50); 10/minute; audited (`live.whiteboard.save`)                                                                                                       |
| `POST /api/live-sessions/:sessionId/whiteboard/snapshots/:id/restore` | class teacher           | Saves the current board, then brings the copy back for everyone (new epoch); `204`; 10/minute; audited (`live.whiteboard.restore`)                                        |
| `POST /api/live-sessions/:sessionId/whiteboard/images`                | who may draw            | Multipart `file`: PNG, JPEG or WebP up to 5 MB (D7); `{ image: { fileId, url } }`; 30/minute                                                                              |
| `GET /api/live-sessions/:sessionId/whiteboard/images/:fileId`         | anyone who can see it   | The image, same-origin only; `404` for another class's or school's image, or a file that isn't a whiteboard image                                                         |

Drawing works only while the class is live; after it the board is read only. The teacher always
draws; a student only if allowed for them or for everyone. School administrators read only.

Also changed in Sprint 17:

- `PATCH /api/live-sessions/:sessionId/participants/:userId` accepts `whiteboardAllowed`
  ("Can draw on the whiteboard"); the controls' `me` and `students` include it.
