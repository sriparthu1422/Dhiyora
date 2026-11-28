# DHIYORA — PROJECT MASTER INSTRUCTIONS

Source of truth: `Dhiyora_implementation_plan.pdf` (Dhiyora — Phased Development Plan).
Detailed rules live in `.claude/rules/`. This file is the summary; the rule files are binding.

## 1. Project identity

- **Project name:** Dhiyora. Do not rename the project to "EdTech" or anything else.
- Dhiyora is a classroom and learning management platform: one integrated platform for
  teachers, students and institutions (Teacher, Student and Admin experiences).
- We are building a maintainable product, not a collection of generated screens.

## 2. Product layers and current scope

| Layer | Name | Status |
|-------|------|--------|
| Layer 1 | Dhiyora LMS — Learning Management System | **In scope — build first** |
| Layer 2 | Dhiyora Classroom — real-time teaching and collaboration | **In scope — build second, on top of Layer 1** |
| Layer 3 | Dhiyora Intelligence — AI features | **Deferred — do not implement** |

Approved strategy: **Layer 1 + Layer 2 → Integration → Complete Testing → Layer 3** (Layer 3 only
after separate approval). Layer 2 is integrated with Layer 1; it is not a separate application.

See: [rules/project-scope.md](rules/project-scope.md), [rules/ai-restrictions.md](rules/ai-restrictions.md)

## 3. Non-negotiable rules (summary)

1. **No AI implementation.** No AI Tutor, AI Quiz/Homework Generator, AI Lesson Planner, AI
   Summaries, LLM APIs, RAG, embeddings, vector databases, AI API keys, `ai/` controllers or
   operational AI services. Architecture may be *prepared* for future AI.
2. **Plan before implementing.** Inspect, plan, and **wait for approval** before changing files.
3. **One approved feature at a time.** Never implement the entire platform in one operation.
4. **Server-side enforcement.** Authorization, validation, quiz timing/grading and classroom
   permissions are enforced on the server. Hiding a button is not sufficient.
5. **School-level (tenant) data isolation** on every school-owned record.
6. **Never expose secrets** in frontend code; never hardcode secrets.
7. **Never claim tests passed unless they were actually executed.**
8. **No new technologies or significant dependencies without a clear reason and owner approval.**

## 4. Technology stack (frozen)

Next.js + React + TypeScript, Tailwind CSS, shadcn/ui, Zustand, TanStack Query, React Hook Form + Zod ·
NestJS (Node.js, REST) · PostgreSQL + Prisma · Redis + BullMQ · Google Identity Services / OIDC with
secure HttpOnly cookie sessions · Google Cloud Storage · LiveKit (WebRTC, Egress), WebSocket, Konva.js,
Yjs, PDF.js, FFmpeg · Jest, Vitest, Supertest, Playwright, k6 · pnpm + Turborepo, Docker, GitHub,
GitHub Actions, Cloudflare, Sentry + OpenTelemetry.

Architecture: **modular monolith**, with separately managed real-time media infrastructure (LiveKit).

See: [rules/tech-stack.md](rules/tech-stack.md), [rules/architecture.md](rules/architecture.md)

## 5. Brand colors and website color palette

- The official brand and website color palette is **Indigo, Violet, Sky Blue, Lavender and Mint**.
- Apply these colors consistently throughout the website, including UI components, buttons,
  backgrounds, navigation menus, dashboards and other design elements.
- Maintain a modern, professional, visually appealing and accessible design, with consistent color
  usage, proper contrast and readability across all screens.
- **Do not introduce additional brand colors without the project owner's explicit approval.**

## 6. Rule files

| File | Covers |
|------|--------|
| [rules/project-scope.md](rules/project-scope.md) | Layers, development stages, sprint order, frozen decisions |
| [rules/ai-restrictions.md](rules/ai-restrictions.md) | Prohibited AI work and permitted AI-readiness preparation |
| [rules/tech-stack.md](rules/tech-stack.md) | Approved technologies and dependency policy |
| [rules/architecture.md](rules/architecture.md) | Modular monolith, repo structure, architecture rules, integration |
| [rules/security.md](rules/security.md) | Authentication, sessions, RBAC, tenant isolation, files, media secrets |
| [rules/layer1-lms.md](rules/layer1-lms.md) | Layer 1 phase requirements (1.1–1.12) |
| [rules/layer2-classroom.md](rules/layer2-classroom.md) | Layer 2 phase requirements (2.1–2.12) |
| [rules/development-workflow.md](rules/development-workflow.md) | Plan-first workflow, feature prompt, final report |
| [rules/testing.md](rules/testing.md) | Testing levels, testing rules, acceptance test catalogues |
| [rules/release-gates.md](rules/release-gates.md) | Layer 1 gate and Layer 1 + Layer 2 release gate |
| [rules/code-quality.md](rules/code-quality.md) | Code quality and completion requirements |
| [rules/git-workflow.md](rules/git-workflow.md) | Branching, pull requests, milestone tags |

## 7. Working sequence

One sprint, one feature, one review, one test report and one Git commit at a time.
Do not proceed to the next feature without the project owner's approval.
