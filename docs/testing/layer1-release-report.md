# Layer 1 (Dhiyora LMS) release report

- **Release:** Layer 1, milestone tag `dhiyora-lms-v1` (Sprint 12, ADR 0015)
- **Code tested:** branch `feature/lms-release`, based on `develop` at `466d06e` (Sprints 1–11 and the
  X-Forwarded-For fix)
- **Date:** 2026-12-05
- **Environment:** Windows 11, Node 24, PostgreSQL 18 and Redis 8 in Docker, Chromium (Playwright)
- **Status:** automated release tests **passed**; manual checks **passed**; limitations **accepted** by the
  project owner on 2026-12-05. CI **passed** on pull request #13 (`feature/lms-release` → `develop`) and
  on pull request #14 (`develop` → `main`). Released: `dhiyora-lms-v1` is tagged on `main`.

Every result below comes from an actual run on the code in this branch. No result is copied from an
earlier sprint.

## 1. Automated test results

| Check                                    | Command                | Result                                                |
| ---------------------------------------- | ---------------------- | ----------------------------------------------------- |
| Formatting                               | `pnpm format:check`    | Clean                                                 |
| Lint                                     | `pnpm lint`            | Clean (0 errors, 0 warnings)                          |
| Types                                    | `pnpm typecheck`       | Clean                                                 |
| Unit tests                               | `pnpm test`            | **281 passed**: API 118, UI 73, validation 61, web 29 |
| API integration (real PostgreSQL, Redis) | `pnpm test:e2e`        | **237 passed** in 14 files                            |
| Production build                         | `pnpm build`           | Succeeded                                             |
| End-to-end (Playwright, Chromium)        | `pnpm test:e2e:web`    | **45 passed** (about 54 s), twice in a row            |
| Backup and restore drill                 | `pnpm db:backup-drill` | **Passed**: 26 tables, 117 rows restored identically  |

One full Playwright run before these timed out:

- 6 tests showed about 14 minutes each, against a 30-second test timeout, with dropped connections;
- this fits the whole machine pausing during the run;
- the next two full runs passed completely (45 and 45).

It is recorded here for completeness.

## 2. Layer 1 release gate (S12-1)

`apps/web/e2e/release-gate.spec.ts` walks the whole gate through the UI, in a new school:

Login → Teacher Dashboard → Create School/Class → Generate Class Code → Student Login → Join Class
→ Teacher Publishes Materials → Student Views Materials → Teacher Publishes Assignment → Student
Submits → Teacher Grades → Student Views Result → Teacher Publishes Quiz → Student Takes Quiz →
Student Views Score.

**Result: passed** (about 12 s), in both full runs.

**Differences from the gate as written:**

- Only the platform administrator creates schools (decision S6-1), so the journey starts with them
  creating the school and inviting the teacher.
- Sign-in uses the test-only endpoint; real Google sign-in is checked by hand (M2, M4).

## 3. Acceptance catalogue (27 tests)

Paths are under `apps/web/e2e/` for Playwright (browser) and `apps/api/test/` for API integration.
Every listed test passed in the runs above.

| ID      | Expected outcome                                   | Browser test                                   | API integration test                                                     |
| ------- | -------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------ |
| AUTH-01 | Teacher reaches teacher dashboard                  | `dashboards.spec.ts`, `auth.spec.ts`           | `auth/auth.e2e-spec.ts`                                                  |
| AUTH-02 | Student reaches student dashboard                  | `dashboards.spec.ts`                           | `auth/auth.e2e-spec.ts`                                                  |
| AUTH-03 | Unauthenticated user cannot access protected pages | `auth.spec.ts` (3 tests)                       | `auth/auth.e2e-spec.ts`; route sweep (every route)                       |
| AUTH-04 | Student cannot use teacher-only operations         | `dashboards.spec.ts`                           | `access/access.e2e-spec.ts`                                              |
| AUTH-05 | Revoked session cannot access protected APIs       | `auth.spec.ts`                                 | `auth/auth.e2e-spec.ts`                                                  |
| USER-01 | Valid profile is saved                             | `onboarding.spec.ts`                           | `access/access.e2e-spec.ts`                                              |
| SCH-01  | School record is created                           | `classes.spec.ts`, release gate                | `classes/classes.e2e-spec.ts`                                            |
| CLS-01  | Class linked to correct school and teacher         | `classes.spec.ts` (CLS-01/02/03)               | `classes/classes.e2e-spec.ts`, `database/schema.e2e-spec.ts`             |
| CLS-02  | Code is unique and valid                           | `classes.spec.ts` (CLS-01/02/03), release gate | `classes/classes.e2e-spec.ts`, `database/schema.e2e-spec.ts`             |
| CLS-03  | Eligible student can enroll                        | `classes.spec.ts` (CLS-01/02/03), release gate | `classes/classes.e2e-spec.ts`                                            |
| CLS-04  | Invalid or expired code is rejected                | `classes.spec.ts`                              | `classes/classes.e2e-spec.ts`                                            |
| CLS-05  | No access to another school's records              | `classes.spec.ts`                              | `classes/`, `materials/`, `assignments/`, `quizzes/` specs               |
| MAT-01  | File stored and metadata saved                     | `materials.spec.ts`, release gate              | `materials/materials.e2e-spec.ts`                                        |
| MAT-02  | Unauthorized student cannot download               | `materials.spec.ts`                            | `materials/materials.e2e-spec.ts`                                        |
| ASM-01  | Assignment published to the correct class          | `assignments.spec.ts`, release gate            | `assignments/assignments.e2e-spec.ts`                                    |
| ASM-02  | Student submission is saved                        | `assignments.spec.ts`, release gate            | `assignments/assignments.e2e-spec.ts`                                    |
| ASM-03  | Late status correctly calculated                   | — (needs a past due date; server clock)        | `assignments/assignments.e2e-spec.ts`                                    |
| ASM-04  | Teacher feedback and marks are saved               | `assignments.spec.ts`, release gate            | `assignments/assignments.e2e-spec.ts`                                    |
| QUIZ-01 | Quiz and questions are saved                       | `quizzes.spec.ts`, release gate                | `quizzes/quizzes.e2e-spec.ts`, `database/schema.e2e-spec.ts`             |
| QUIZ-02 | Eligible student can start an attempt              | `quizzes.spec.ts`, release gate                | `quizzes/quizzes.e2e-spec.ts`                                            |
| QUIZ-03 | Answers saved and evaluated correctly              | `quizzes.spec.ts`, release gate                | `quizzes/quizzes.e2e-spec.ts`                                            |
| QUIZ-04 | Duplicate or unauthorized attempts rejected        | `quizzes.spec.ts`                              | `quizzes/quizzes.e2e-spec.ts`                                            |
| ATT-01  | Attendance record is saved                         | `attendance-notifications.spec.ts`             | `attendance/attendance.e2e-spec.ts`                                      |
| ATT-02  | Student sees only their permitted records          | `attendance-notifications.spec.ts`             | `attendance/attendance.e2e-spec.ts`                                      |
| NOT-01  | Notification reaches intended recipient            | `attendance-notifications.spec.ts`             | `notifications/notifications.e2e-spec.ts`                                |
| NOT-02  | Read status is persisted                           | `attendance-notifications.spec.ts`             | `notifications/notifications.e2e-spec.ts`, `database/schema.e2e-spec.ts` |
| AUD-01  | Sensitive administrative changes are recorded      | `admin.spec.ts`                                | `admin/admin.e2e-spec.ts`                                                |

**Result: 27 of 27 covered and passing.**

## 4. Security tests (`.claude/rules/security.md`)

| Test                                       | Where                                                                                                                                                      | Result         |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Expired sessions                           | `auth/auth.e2e-spec.ts` (expired, unknown and revoked tokens; suspended accounts)                                                                          | Passed         |
| Unauthorized API requests                  | `security/route-sweep.e2e-spec.ts`: every route found from the controllers; all but 5 reviewed public routes answer `401` without a session                | Passed         |
| Role and tenant isolation                  | AUTH-04, CLS-05, admin scoping tests                                                                                                                       | Passed         |
| File upload restrictions                   | `materials/`, `assignments/` specs; `materials.spec.ts` (type, size, content signature)                                                                    | Passed         |
| SQL injection                              | `security/injection.e2e-spec.ts`: 8 attack strings against every search, filter and id; nothing widened a query, nothing changed, no delay from `pg_sleep` | Passed         |
| Cross-site scripting                       | stored HTML comes back unchanged as JSON with `nosniff`; `hardening.spec.ts`: HTML in a class name is shown as text and never runs                         | Passed         |
| Cross-site request forgery                 | route sweep: every changing route answers `403` without the token, even when signed in; another `Origin` is refused                                        | Passed         |
| Rate limiting                              | sign-in (per address), class code (per account, and two accounts on one address), general limit                                                            | Passed         |
| Client address spoofing                    | `client-address.spec.ts`: a made-up `X-Forwarded-For` is ignored (ADR 0014)                                                                                | Passed         |
| Browser security headers                   | `hardening.spec.ts` (S12-5)                                                                                                                                | Passed         |
| Backup and recovery                        | `pnpm db:backup-drill` ([procedure](backup-and-restore.md))                                                                                                | Passed         |
| WebSocket authentication, recording access | Layer 2: no WebSockets or recordings exist yet                                                                                                             | Not applicable |

**Mutation checks.** Each safeguard was broken on purpose and the tests were run; each break was
caught. Every file was then restored and confirmed identical (`cmp`), and the test database's
collation was put back:

| Safeguard broken                                        | Caught by                                 |
| ------------------------------------------------------- | ----------------------------------------- |
| An extra route made public                              | route sweep (public list)                 |
| CSRF check skipped for `DELETE`                         | route sweep (listed every `DELETE` route) |
| Strict limits counted per address again                 | 2 class-code limit tests                  |
| Case-sensitive collation on `User.name`                 | S12-6 sort test                           |
| Data left out of the restore                            | backup drill reported FAILED              |
| API trusting `X-Forwarded-For` from loopback (ADR 0014) | `client-address.spec.ts`                  |

**Open security findings:**

- critical or high: none;
- medium: listed in section 6 for acceptance.

## 5. Manual checks (S12-7)

Checklist: [layer1-manual-checks.md](layer1-manual-checks.md). It covers real Google sign-in for a
teacher and a student, signing out, every dashboard, and a phone screen.

**Result: passed.** The project owner ran M1–M9 with real Google accounts on 2026-12-05 and reported all
nine as Pass.

## 6. Known limitations to accept (non-blocking)

The release rules require lower-severity issues to be documented and accepted explicitly.

**Medium (planned fix):**

1. Uploaded files are checked for type, size and content signature, but not scanned for malware
   (Sprint 21).
2. There is no strict script policy (CSP with nonces); the other browser security headers are in
   place (Sprint 21).
3. Google Cloud Storage has not yet been checked against a real bucket. Automated tests use the
   local storage driver (Sprint 23, S12-7).
4. Rate-limit counters are kept in memory, which is correct only with a single API instance. Several
   instances need shared storage in Redis (Sprint 23).
5. In production, `/api` must go straight to the API through a trusted load balancer with
   `TRUST_PROXY` set. Until then every user shares the web server's address for the general limit
   (ADR 0014, Sprint 23).
6. A consent process for younger students must exist before a public launch. This is a policy
   requirement, not code.

**Low:**

7. Notifications are polled every 60 seconds; there is no email or push.
8. Not built yet: bulk import, deleting schools, notification settings, changing an admin's role,
   charts (S11-8).
9. Quizzes have no question banks, random order, images, partial credit or per-student extra time.
10. A student removed from a class keeps their STUDENT role in the school. A file link already
    issued keeps working for up to 5 minutes after access is removed.
11. An unknown dashboard address shows the not-found page but returns HTTP 200 (Next.js 16 with
    Cache Components, ADR 0007).
12. Installed Node is 24.14; the Nest CLI asks for 24.15 or later.

**Owner acceptance:** accepted by the project owner on 2026-12-05. None of these blocks the
`dhiyora-lms-v1` tag.

## 7. Release steps (S12-8)

After the owner approves this report:

1. Merge `feature/lms-release` into `develop` once its CI passes.
2. Merge `develop` into `main`.
3. Tag `dhiyora-lms-v1` on `main`.

Layer 2 (Sprint 13) starts only after the tag.
