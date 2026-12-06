# Dhiyora

Dhiyora is a classroom and learning management platform — one integrated platform for teachers,
students and institutions.

| Layer   | Name                 | Status                                   |
| ------- | -------------------- | ---------------------------------------- |
| Layer 1 | Dhiyora LMS          | Released (`dhiyora-lms-v1`)              |
| Layer 2 | Dhiyora Classroom    | In development (Sprint 13: live classes) |
| Layer 3 | Dhiyora Intelligence | Deferred                                 |

The approved plan is [`Dhiyora_implementation_plan.pdf`](Dhiyora_implementation_plan.pdf). Project rules
for development are in [`.claude/CLAUDE.md`](.claude/CLAUDE.md) and [`.claude/rules/`](.claude/rules/).

## Repository layout

```
apps/web             Next.js web application (Teacher, Student, Admin)
apps/api             NestJS REST API (modular monolith)
packages/types       Shared TypeScript types and API contracts
packages/validation  Shared Zod schemas
packages/ui          Dhiyora design system (shadcn/ui on Radix, Dhiyora theme)
packages/config      Shared TypeScript and ESLint configuration
prisma/              Prisma schema and migrations
docs/                Architecture, database, API, testing and decision records
docker/              Local infrastructure configuration
```

## Prerequisites

- Node.js 24 LTS (24.15 or later recommended)
- pnpm 12 (`corepack enable` or a global install)
- Docker Desktop (running)

## Getting started

```bash
cp .env.example .env          # local configuration — never commit .env
pnpm install                  # installs dependencies and generates the Prisma client
pnpm db:up                    # starts PostgreSQL, Redis and LiveKit in Docker
pnpm dev                      # web on http://localhost:3000, API on http://localhost:4000/api
```

Open http://localhost:3000 and sign in with Google (set `GOOGLE_CLIENT_ID` in `.env` first).
http://localhost:3000/status shows whether the web app, API and database are connected.

## Common commands

| Command                             | Purpose                                                        |
| ----------------------------------- | -------------------------------------------------------------- |
| `pnpm dev`                          | Run web, API and package watchers                              |
| `pnpm build`                        | Build every package and app                                    |
| `pnpm lint`                         | ESLint across the workspace                                    |
| `pnpm typecheck`                    | TypeScript checks (strict mode)                                |
| `pnpm test`                         | Unit tests (Vitest)                                            |
| `pnpm test:e2e`                     | API integration tests (Vitest + Supertest, real test database) |
| `pnpm test:e2e:web`                 | End-to-end tests (Playwright; run `pnpm build` first)          |
| `pnpm format` / `pnpm format:check` | Prettier                                                       |
| `pnpm db:up` / `pnpm db:down`       | Start / stop local PostgreSQL and Redis                        |

See [`docs/testing/README.md`](docs/testing/README.md) for details.
