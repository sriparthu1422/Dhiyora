# 0003 — Toolchain versions for Sprint 1

- **Status:** Accepted
- **Date:** 2026-11-28

Latest **stable** versions were chosen unless a compatibility constraint required otherwise.

| Tool               | Version                | Reason                                                                                                 |
| ------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------ |
| Node.js            | 24 LTS                 | Plan requires Node.js LTS                                                                              |
| pnpm / Turborepo   | 12.21 / 2.11           | Latest                                                                                                 |
| TypeScript         | 6.0                    | TypeScript 7.0 is not yet supported by typescript-eslint (requires <6.1) or the NestJS CLI (pins ~6.0) |
| Next.js / React    | 16.4 / 19.3            | Latest                                                                                                 |
| Tailwind CSS       | 4.3                    | Latest; loaded through the Turbopack loader as in the official Next.js 16 template                     |
| NestJS             | 12.6                   | Latest; see ADR 0002                                                                                   |
| Prisma             | 7.10                   | Latest stable; the npm `latest` tag points to an 8.0 release candidate, which is not used              |
| PostgreSQL / Redis | 18 / 8 (Docker images) | Latest stable majors                                                                                   |
| ESLint             | 9                      | The official Next.js 16 template uses ESLint 9; React ESLint plugins do not yet support ESLint 10      |
| Vitest             | 4                      | Version used by the official NestJS 12 template                                                        |
| Playwright         | 1.65                   | Latest                                                                                                 |
| Zod                | 4.6                    | Latest                                                                                                 |
