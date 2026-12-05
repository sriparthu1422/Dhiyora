# Architecture

Dhiyora is a **modular monolith** with separately managed real-time media infrastructure (LiveKit,
from Layer 2). See [ADR 0001](../decisions/0001-monorepo-and-modular-monolith.md).

## Runtime view (Sprint 1)

```
Browser ──► Next.js web (apps/web, :3000)
              │  same-origin /api/* forwarded by Next.js rewrites
              ▼
           NestJS API (apps/api, :4000, routes under /api)
              │  Prisma 7 + pg driver adapter
              ▼
           PostgreSQL 18            Redis 8 (used from the notifications sprint)
```

- The browser only talks to the web origin. This keeps session cookies (Sprint 3) first-party and
  HttpOnly, and avoids cross-origin requests.
- `API_URL` (server-side only) tells Next.js where the API is.

## Workspace packages

| Package               | Responsibility                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------- |
| `@dhiyora/web`        | Next.js App Router application (Teacher, Student, Admin experiences)                        |
| `@dhiyora/api`        | NestJS REST API; one Nest module per domain (`health`, later `auth`, `users`, `schools`, …) |
| `@dhiyora/types`      | Shared TypeScript types and API contracts                                                   |
| `@dhiyora/validation` | Shared Zod schemas (web forms and API input validation)                                     |
| `@dhiyora/ui`         | Design system — see [design-system.md](design-system.md)                                    |
| `@dhiyora/config`     | Shared tsconfig and ESLint configuration                                                    |

Shared packages are compiled to `dist/` (ESM + type declarations); Turborepo builds them before the apps.

## API module conventions

- One Nest module per domain under `apps/api/src/<domain>/`.
- `PrismaModule` is global and provides the single `PrismaService`.
- Configuration is validated at startup (`src/config/env.ts`); the API refuses to start on invalid values.
- `setupApp()` holds global HTTP configuration shared by `main.ts` and the integration tests.

## File storage

Uploaded files (study materials from Sprint 7; assignment files and hand-ins from Sprint 8) are kept in private storage behind the `FileStorage`
interface: a local folder in development and tests, Google Cloud Storage in production. Users get
5-minute signed links after the API checks their access. See [file-storage.md](file-storage.md).
