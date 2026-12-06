# Testing

Rules: [`.claude/rules/testing.md`](../../.claude/rules/testing.md). Tooling decision:
[ADR 0002](../decisions/0002-nestjs-12-with-vitest.md).

| Level           | Tool                                | Location                      | Command             |
| --------------- | ----------------------------------- | ----------------------------- | ------------------- |
| Unit            | Vitest                              | `**/*.spec.ts` next to source | `pnpm test`         |
| API integration | Vitest + Supertest, real PostgreSQL | `apps/api/test/*.e2e-spec.ts` | `pnpm test:e2e`     |
| End-to-end      | Playwright (Chromium)               | `apps/web/e2e/*.spec.ts`      | `pnpm test:e2e:web` |

End-to-end runs start the built API against the **test** database with `AUTH_TEST_MODE=true` and sign in
through `POST /api/auth/test-login`; real Google sign-in is verified manually. Stop `pnpm dev` first.

## Running locally

```bash
pnpm db:up                 # PostgreSQL + Redis
pnpm test                  # unit
pnpm test:e2e              # API integration (uses TEST_DATABASE_URL, never the dev database)
pnpm build && pnpm test:e2e:web   # Playwright starts the built API and web app
```

First Playwright run: `pnpm --filter @dhiyora/web exec playwright install chromium`.

## Release and security suites (Sprint 12)

| Suite                | Location                                         | What it proves                                                                                         |
| -------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Layer 1 release gate | `apps/web/e2e/release-gate.spec.ts`              | The whole LMS journey, from sign-in to the quiz score, through the UI                                  |
| Route sweep          | `apps/api/test/security/route-sweep.e2e-spec.ts` | Every route needs a session (except 5 reviewed public ones); every changing route needs the CSRF token |
| Injection            | `apps/api/test/security/injection.e2e-spec.ts`   | SQL injection strings stay plain text; stored HTML comes back unchanged as JSON                        |
| Hardening            | `apps/web/e2e/hardening.spec.ts`                 | Security headers, HTML shown as text, every dashboard page at phone and tablet sizes                   |
| Backup drill         | `pnpm db:backup-drill`                           | A backup restores into a new database with identical row counts ([procedure](backup-and-restore.md))   |

Tests named with an acceptance ID (e.g. `CLS-05`) belong to the catalogue in
`.claude/rules/testing.md`. The mapping is in the release report.

## Live classes (Sprints 13–15)

`pnpm db:up` also starts a local LiveKit server (Docker, ports 7880–7882), and the end-to-end tests
use it.

| Suite                 | Location                                       | What it proves                                                                                                        |
| --------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Live classes (API)    | `apps/api/test/live/live.e2e-spec.ts`          | LIVE-01–04, END-01/02, INT-01–05, INT-10–12; signed webhook; rate limit. LiveKit is replaced by a fake                |
| LiveKit smoke (API)   | `apps/api/test/live/livekit-smoke.e2e-spec.ts` | The real LiveKit server accepts our room, pass and removal calls. Skipped locally without settings; fails in CI       |
| Live classes (UI)     | `apps/web/e2e/live-classes.spec.ts`            | Schedule, start, join and end through the UI, with the real LiveKit server                                            |
| Video and audio       | `apps/web/e2e/video-audio.spec.ts`             | LIVE-05, LIVE-06; device choice; blocked and missing devices; reconnection (real LiveKit, simulated devices)          |
| Chat (API)            | `apps/api/test/live/live-chat.e2e-spec.ts`     | CHAT-01/02 via the API; who reads and writes; moderation; rate limit; HTML kept as text; INT-10                       |
| Screen share, chat    | `apps/web/e2e/screen-share-chat.spec.ts`       | LIVE-07; CHAT-01, CHAT-02 (reload), XSS, removing messages, student chat off, reading after the class                 |
| Chat helpers (unit)   | `apps/web/lib/live-chat.spec.ts`               | Merging, reading room events (only the server's shapes), applying them, screen sharing on computers only              |
| Live media (unit)     | `apps/web/lib/live-media.spec.ts`              | Device error messages, signal labels, tile order, remembered devices, video quality by role                           |
| Controls (API)        | `apps/api/test/live/live-controls.e2e-spec.ts` | LIVE-08, LIVE-09 via the API; permissions in room passes; one screen sharer; chat per student; remove; INT-10         |
| Controls (UI)         | `apps/web/e2e/classroom-controls.spec.ts`      | LIVE-08, LIVE-09, locked microphone (also after reload), chat per student, student screen share, remove/let in        |
| Controls (unit)       | `apps/web/lib/live-controls.spec.ts`           | Reading controls events (only the server's shapes), applying them, raised hands in order, lock messages               |
| Whiteboard (unit)     | `apps/api/src/live/whiteboard-check.spec.ts`   | The change check: new, changed and deleted items, pages and view teacher-only, client IDs, out of order, catching up  |
| Whiteboard (API)      | `apps/api/test/live/whiteboard.e2e-spec.ts`    | WB-01, WB-02, WB-05 via the API; D3 who may draw; D4 own items only; live only; copies; images; other schools; INT-10 |
| Whiteboard (UI)       | `apps/web/e2e/whiteboard.spec.ts`              | WB-01 to WB-05 with the real LiveKit server: draw, see, undo, draw together, pages, reload, export, images, copies    |
| Whiteboard (web unit) | `apps/web/lib/whiteboard.spec.ts`              | Board model, permissions, summary, and the sync engine against a fake server (batching, retries, reloads)             |

Playwright runs the full Chromium build with Chrome's simulated camera and microphone
(`--use-fake-device-for-media-stream`); each test grants or refuses the camera and microphone itself.
The screen sharing test gives the teacher's page a moving test pattern in place of a real screen,
because the CI machine (Linux, no display) has no screen to capture. Everything after the browser's
picker is real: publishing to LiveKit and the student's view. The classroom controls test does the
same for a student, and shows that taking the permission away stops the screen on LiveKit's side.

## Continuous integration

`.github/workflows/ci.yml` runs on pushes to `main`, `develop` and `feature/**`, and on pull requests:
format check → lint → typecheck → unit tests → build → API integration tests → Playwright.
The LiveKit container is started before the tests.

## Test reports

Each sprint's executed results are recorded in that sprint's final report.

- [Layer 1 release report](layer1-release-report.md): results, the 27 acceptance tests, the security
  tests and the limitations to accept.
- [Layer 1 manual checks](layer1-manual-checks.md): real Google sign-in and dashboards, run by the
  owner.
