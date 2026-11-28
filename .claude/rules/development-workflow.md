# Development Workflow

## Core rules

- Work on **one approved feature at a time**.
- **Never implement the entire Dhiyora platform in one operation.**
- Work in strict sequence: one sprint, one feature, one review, one test report, one Git commit.
- **Do not proceed to the next feature without the project owner's approval.**
- Use Plan Mode for inspection and planning; use manual approval for consequential changes and
  commands. Do not request or rely on unrestricted permissions to go faster.

## Workflow per feature

Requirement → Plan Mode → Repository inspection → Implementation proposal → **Owner approves** →
Claude implements → Claude runs tests → Owner reviews → Git commit.

## Before implementing any feature

1. Inspect existing code.
2. Understand the existing architecture.
3. Explain the proposed implementation.
4. Identify affected files (frontend, backend, database).
5. Identify database changes and required migrations.
6. Identify API changes (endpoints and their contracts).
7. Identify security and authorization implications.
8. Present the implementation plan.

**Wait for approval before making changes.** Do not create files, install packages or run destructive
commands until the plan is approved.

## Implementation requirements (after approval)

- Implement only the approved feature.
- Follow the approved Dhiyora architecture and existing coding conventions.
- Reuse existing components and services.
- Do not introduce unnecessary dependencies.
- Do not change unrelated modules.
- Add appropriate loading, empty, success and error states.
- Implement server-side validation and authorization.

## After implementation

Run the testing steps in `testing.md` and fix all failures before reporting.

## Final report (required for every feature)

1. Files created.
2. Files modified.
3. Database changes.
4. API endpoints created or changed.
5. Dependencies added.
6. Tests executed.
7. Actual test results.
8. Known limitations.
9. Security considerations.
10. Recommended Git commit message.

## Standard feature prompt format

```
DHIYORA — FEATURE IMPLEMENTATION PROMPT
Current development stage: [ENTER PHASE]
Feature: [ENTER FEATURE NAME]
Objective: [EXPLAIN WHAT THE FEATURE MUST DO]
```
Requests in this format follow the full workflow above.
