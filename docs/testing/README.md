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

## Continuous integration

`.github/workflows/ci.yml` runs on pushes to `main`, `develop` and `feature/**`, and on pull requests:
format check → lint → typecheck → unit tests → build → API integration tests → Playwright.

## Test reports

Each sprint's executed results are recorded in that sprint's final report. The Layer 1 release report
is written to this folder in Sprint 12.
