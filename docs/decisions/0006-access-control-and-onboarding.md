# 0006 — Access control, suspension and onboarding

- **Status:** Accepted (Sprint 4 plan approved by the owner on 2026-11-29)
- **Date:** 2026-11-29
- **Source:** Plan Phase 1.3 (RBAC, account suspension, school membership verification), decisions D2/D3.

## Decision

### Permissions

- `@RequirePermission('<key>', { schoolParam })` on a route; a global `PermissionsGuard` (after the
  session guard) enforces it on the server.
- Resolution is in code (`src/access/permissions.ts`) from the permission catalogue — the source of truth
  that the seed mirrors into the Role/Permission tables. No database query per request.
- A school-scoped role grants its permissions in that school only. The platform administrator
  (ADMIN with no school) holds the ADMIN permissions in every school but **not** teaching permissions.
- Suspended users hold no permissions.

### Suspension

- Sign-in is refused for a suspended account (no session is created).
- On every request the session guard checks the account status; a suspended user's current session is
  revoked, the cookie cleared and the request refused (`403`). The suspend action itself is Sprint 11.

### Getting access (D2: signing in grants nothing)

- **Invitation** (new table): school admin or platform admin invites an email address as TEACHER or
  ADMIN. Matched to the invitee by their Google-verified email at sign-in; no email is sent.
  Expires after 14 days. One pending invitation per school, email and role (partial unique index).
  Student invitations are linked to a class and arrive with class management (Sprint 6).
- **AccessRequest** (new table): a signed-in user asks for TEACHER access with the school's code;
  a school admin approves or rejects. One pending request per user, school and role.
- Accepting/approving grants the role and the teacher/student profile in one transaction.
- Unknown or someone else's invitation and another school's request return `404` (no probing).

### Audit

`role.grant`, `invitation.create|accept|decline|revoke` and `access_request.create|approve|reject` are
written to `AuditLog` inside the same transaction as the change.

## Consequences

- Real teacher-only endpoints (classes, assignments, …) only need the decorator.
- The screens for sending invitations and reviewing requests come with school management (Sprint 6) and
  the admin dashboard (Sprint 11); until then these are API-only and covered by integration tests.
