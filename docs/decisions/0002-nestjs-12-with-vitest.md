# 0002 — NestJS 12 (ESM) with Vitest for API tests

- **Status:** Accepted — approved by the project owner on 2026-11-28
- **Date:** 2026-11-28

## Context

The plan lists "Jest + Vitest" for testing and "Jest / Supertest" for API and integration tests.
NestJS 12, the current major version, is published as ES modules, and its official project template
tests with Vitest. Running Jest against ES modules requires experimental Node.js flags.

Options considered:

1. NestJS 12 + Vitest (official setup).
2. NestJS 11 (CommonJS) + Jest — previous major, would need a major upgrade later.
3. NestJS 12 + Jest — fragile ESM test setup.

## Decision

Use **NestJS 12 with Vitest + Supertest** for API unit and integration tests. Vitest is already part of the
approved stack, so the same runner is used for the web app, the shared packages and the API.
Jest is not used.

From the NestJS 12 template we deliberately did **not** adopt `oxlint` (ESLint is the approved linter),
`@nestjs/observe` or `@nestjs/mau` (not in the approved stack).

## Consequences

- One test runner across the workspace.
- API relative imports use the `.js` extension (Node.js ESM resolution).
