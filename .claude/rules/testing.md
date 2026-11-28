# Testing Rules

A layer is **not** complete because pages look good or the application runs. Every feature needs test
cases, expected outcomes and recorded results.

## After every feature

- Run unit tests.
- Run integration tests.
- Run relevant API tests.
- Run TypeScript checks.
- Run linting (ESLint).
- Run relevant E2E (Playwright) tests.
- Fix failures before proceeding.

**Never claim tests passed unless they were actually executed.** Report actual results.
A checked checklist item is a manual progress marker, not proof; release requires actual automated
test results, logs, reports and reproducible evidence.

## Testing levels

| Level | Tool | Checks |
|-------|------|--------|
| Unit | Jest / Vitest | Individual functions and components |
| API | Supertest | Backend endpoints |
| Database | Prisma + test PostgreSQL | Relationships and persistence |
| Integration | Jest / Supertest | Interaction between modules |
| E2E | Playwright | Complete user workflows |
| Realtime | LiveKit test clients | Audio/video and synchronization |
| Load | k6 | Performance under load |
| Security | OWASP testing tools | Authorization and vulnerabilities |
| Regression | Playwright | Existing features after changes |

Tooling decision (owner-approved, `docs/decisions/0002-nestjs-12-with-vitest.md`): the API runs on
NestJS 12 (ES modules), so API unit and integration tests use **Vitest + Supertest** instead of Jest.

Playwright principles: test user-visible behaviour, isolate tests, avoid unnecessary dependence on
third-party services.

## Layer 1 acceptance catalogue (minimum, 27)

| ID | Test | Expected outcome |
|----|------|------------------|
| AUTH-01 | Teacher Google Sign-In | Teacher reaches teacher dashboard |
| AUTH-02 | Student Google Sign-In | Student reaches student dashboard |
| AUTH-03 | Invalid authentication | Unauthenticated user cannot access protected pages |
| AUTH-04 | Role separation | Student cannot access teacher-only operations |
| AUTH-05 | Session logout | Revoked session cannot access protected APIs |
| USER-01 | Create user profile | Valid profile is saved |
| SCH-01 | Create school | School record is created |
| CLS-01 | Create class | Class linked to correct school and teacher |
| CLS-02 | Generate class code | Code is unique and valid |
| CLS-03 | Join class | Eligible student can enroll |
| CLS-04 | Unauthorized enrollment | Invalid or expired code is rejected |
| CLS-05 | Tenant isolation | Users cannot access another school's records |
| MAT-01 | Upload material | Valid file stored and metadata saved |
| MAT-02 | Unauthorized download | Unauthorized student cannot download private file |
| ASM-01 | Create assignment | Assignment published to the correct class |
| ASM-02 | Submit assignment | Student submission is saved |
| ASM-03 | Late submission | Late status correctly calculated |
| ASM-04 | Grade submission | Teacher feedback and marks are saved |
| QUIZ-01 | Create quiz | Quiz and questions are saved |
| QUIZ-02 | Start quiz | Eligible student can start an attempt |
| QUIZ-03 | Submit quiz | Answers saved and evaluated correctly |
| QUIZ-04 | Attempt restriction | Duplicate or unauthorized attempts rejected |
| ATT-01 | Mark attendance | Attendance record is saved |
| ATT-02 | View attendance | Student sees only their permitted records |
| NOT-01 | Create notification | Notification reaches intended recipient |
| NOT-02 | Read notification | Read status is persisted |
| AUD-01 | Audit activity | Sensitive administrative changes are recorded |

## Layer 2 acceptance catalogue (25)

| ID | Test | Expected outcome |
|----|------|------------------|
| LIVE-01 | Teacher schedules class | Session is saved |
| LIVE-02 | Teacher starts session | LiveKit room becomes available |
| LIVE-03 | Student joins | Authorized student joins |
| LIVE-04 | Unauthorized student joins | Access is denied |
| LIVE-05 | Camera control | Camera toggles correctly |
| LIVE-06 | Microphone control | Microphone toggles correctly |
| LIVE-07 | Screen sharing | Authorized screen share works |
| LIVE-08 | Student raise hand | Teacher receives event |
| LIVE-09 | Teacher mutes participant | Server enforces mute |
| CHAT-01 | Send message | Message reaches permitted participants |
| CHAT-02 | Chat persistence | History survives reconnection |
| WB-01 | Draw on whiteboard | Drawing renders |
| WB-02 | Synchronize drawing | Other participants see changes |
| WB-03 | Multiple participants draw | Changes are synchronized |
| WB-04 | Undo/redo | Correct operation is applied |
| WB-05 | Reconnect | Whiteboard state recovers |
| PDF-01 | Open PDF | Document renders |
| PDF-02 | Annotate PDF | Annotation is synchronized |
| REC-01 | Start recording | Recording begins |
| REC-02 | Stop recording | Recording ends correctly |
| REC-03 | Process recording | Recording becomes playable |
| REC-04 | Publish recording | Authorized students can access |
| REC-05 | Unauthorized playback | Access is rejected |
| END-01 | End session | Participants are disconnected appropriately |
| END-02 | Session persistence | Session status is saved |

## Layer integration tests (12)

Both layers may work independently but fail when connected; these are particularly important.

| ID | Integrated workflow | Expected outcome |
|----|---------------------|------------------|
| INT-01 | Schedule class from LMS | Live session links to correct class |
| INT-02 | Student sees upcoming class | Only enrolled students see it |
| INT-03 | Join scheduled class | Correct student identity is used |
| INT-04 | Non-enrolled student attempts entry | Access denied |
| INT-05 | Start and finish class | LMS stores session lifecycle |
| INT-06 | Teacher ends session | Recording process starts if enabled |
| INT-07 | Recording published | Recording appears in class library |
| INT-08 | Student opens recording | Correct authorization is applied |
| INT-09 | Live attendance | Participation data is stored correctly |
| INT-10 | Remove student from class | Future access is revoked |
| INT-11 | Teacher account suspended | New classroom access is blocked |
| INT-12 | School isolation | Other institutions cannot access sessions |

## Performance and security tests

Concurrent classroom participants · Concurrent whiteboard events · Video reconnection after network
interruption · Database query performance · Slow network conditions · Mobile and tablet browser layouts ·
plus the security tests listed in `security.md`.

Live-class capacity: initial pilot target of e.g. 25 participants per room; run load tests at 25, 50 and
100 participants. These are proposed test targets, not guaranteed LiveKit capacity — tune infrastructure
based on measured results.
