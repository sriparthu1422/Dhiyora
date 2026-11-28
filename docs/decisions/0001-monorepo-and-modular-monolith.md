# 0001 — pnpm + Turborepo monorepo, modular monolith

- **Status:** Accepted
- **Date:** 2026-11-28
- **Source:** Dhiyora implementation plan §3 and Phase 1.1

## Context

Dhiyora has a web application, an API and shared code (types, validation, UI). The plan rules out many
independent microservices, Kubernetes or complicated infrastructure for the first release.

## Decision

- One repository managed with **pnpm workspaces** and **Turborepo**.
- `apps/web` (Next.js) and `apps/api` (NestJS) are separate applications with separate responsibilities.
- The API is a **modular monolith**: one Nest module per domain, sharing one database and one identity system.
- Shared code lives in `packages/*` and is compiled before the apps.
- Real-time media (LiveKit) will be separately managed infrastructure (Layer 2).

## Consequences

- One install, one CI pipeline, consistent tooling.
- Domain boundaries are enforced by module structure, not network boundaries; modules must not reach into
  each other's internals (plan §9, decision 3).
