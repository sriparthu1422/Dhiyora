# Dhiyora — repository guide for Claude Code

Project instructions and binding rules: [.claude/CLAUDE.md](.claude/CLAUDE.md) and [.claude/rules/](.claude/rules/).
This file only lists the commands for working in this repository.

## Commands (run from the repository root)

- `pnpm db:up` — start PostgreSQL 18, Redis 8 and LiveKit (Docker). Required before integration and E2E tests.
- `pnpm dev` — web (http://localhost:3000) and API (http://localhost:4000/api).
- `pnpm build` · `pnpm lint` · `pnpm typecheck` · `pnpm format:check`
- `pnpm test` — unit tests (Vitest).
- `pnpm test:e2e` — API integration tests against the `dhiyora_test` database.
- `pnpm test:e2e:web` — Playwright end-to-end tests (requires `pnpm build` first; stop `pnpm dev`; uses the test database and AUTH_TEST_MODE).
- `pnpm db:migrate` — create/apply a migration after editing `prisma/schema.prisma`, then run `pnpm db:generate`.
- `pnpm db:generate` — regenerate the Prisma client.
- `pnpm db:seed` — sync roles/permissions and create the first platform admin (`SEED_ADMIN_EMAIL`).

## Conventions

- The API is ESM (`"type": "module"`): relative imports use the `.js` extension.
- API routes are served under `/api`; the web app forwards `/api/*` to the API (same origin).
- Shared contracts go in `packages/types`; their Zod schemas in `packages/validation`.
- Environment variables are validated in `apps/api/src/config/env.ts`; document new ones in `.env.example`.
- Next.js 16: read the docs bundled in `apps/web/node_modules/next/dist/docs/` before using a Next.js API.
- Architecture decisions are recorded in `docs/decisions/`.
