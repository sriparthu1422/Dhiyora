# API

Base path: `/api`. The browser calls the API through the web origin (`http://localhost:3000/api/...`).
Contracts are defined in `packages/types` and validated with schemas in `packages/validation`.

## Conventions

- **Authentication:** every endpoint requires a valid session cookie unless marked _Public_ below.
  Missing or invalid sessions return `401`.
- **CSRF:** every `POST`/`PUT`/`PATCH`/`DELETE` must send the `X-CSRF-Token` header matching the
  `dhiyora_csrf` cookie (get one from `GET /api/auth/csrf`). Requests from another `Origin` are rejected.
  Failures return `403`.
- **Rate limits:** 300 requests/min per client; sign-in 10/min. Exceeding returns `429`.
- **Errors:** `{ "statusCode": number, "message": string, "error"?: string }`.
- Design: [ADR 0005](../decisions/0005-authentication-sessions-csrf.md).

## `GET /api/health` — Public

| Status | Meaning                                               |
| ------ | ----------------------------------------------------- |
| `200`  | All checks up                                         |
| `503`  | At least one dependency is down (body still returned) |

```json
{
  "status": "ok",
  "service": "dhiyora-api",
  "checks": { "database": "up" },
  "timestamp": "2026-11-28T10:00:00.000Z"
}
```

Error details are logged server-side and never returned. Contract: `HealthResponse`.

## Authentication

### `GET /api/auth/csrf` — Public

Sets the readable `dhiyora_csrf` cookie (SameSite=Strict) and returns `{ "csrfToken": string }`.

### `POST /api/auth/google` — Public, CSRF, 10/min

Body `{ "credential": "<Google ID token>" }`. On success sets the `dhiyora_session` cookie and returns
`{ "user": AuthUser }`.

| Status | Meaning                                                                             |
| ------ | ----------------------------------------------------------------------------------- |
| `200`  | Signed in                                                                           |
| `400`  | Malformed body                                                                      |
| `401`  | Invalid Google credential (bad signature, expired, wrong audience)                  |
| `403`  | Email not verified by Google, or the email belongs to another linked Google account |
| `429`  | Too many sign-in attempts                                                           |

### `GET /api/auth/me`

Returns `{ "user": AuthUser }`:

```json
{
  "user": {
    "id": "cm…",
    "email": "teacher@school.test",
    "name": "Asha Teacher",
    "avatarUrl": "https://…",
    "status": "ACTIVE",
    "roles": [{ "role": "TEACHER", "schoolId": "cm…" }]
  }
}
```

`roles` is empty until the user is given access (Sprint 4). A platform-wide role has `schoolId: null`.

### `POST /api/auth/logout` — CSRF

Revokes the current session and clears the cookie. `204 No Content`.

### `POST /api/auth/test-login` — Public, CSRF, automated tests only

Body `{ "email": string, "name": string, "subject"?: string }`. Behaves like a Google sign-in for a
verified identity. Returns `404` unless `AUTH_TEST_MODE=true`; never available in production.

## Access control (Sprint 4)

Every endpoint below requires a session. Endpoints under `/schools/:schoolId/...` additionally require the
listed permission **in that school** (the platform administrator holds the ADMIN permissions in every
school). Missing permission → `403`. Suspended accounts are refused (`403`) and their session is ended.
Design: [ADR 0006](../decisions/0006-access-control-and-onboarding.md).

### Your access and profile

| Method and path         | Purpose                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/me/access`    | `{ memberships: [{ schoolId, schoolName, roles, permissions }] }` (platform-wide first)                                               |
| `GET /api/me/profile`   | `{ profile }`: name, email, avatar, teacher and student profiles                                                                      |
| `PATCH /api/me/profile` | Body `{ name?, teacherProfile?: { schoolId, title?, bio? } }` — `400` if invalid or empty, `404` for a teacher profile you don't have |

### Invitations

| Method and path                                      | Permission                                     | Purpose                                                                                                                            |
| ---------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/schools/:schoolId/invitations`            | `teacher.manage` (+ `user.manage` for `ADMIN`) | Body `{ email, role: "TEACHER" \| "ADMIN" }` → `201` invitation. `409` duplicate pending or already a member; `404` unknown school |
| `GET /api/schools/:schoolId/invitations`             | `teacher.manage`                               | `{ invitations }` for the school                                                                                                   |
| `POST /api/schools/:schoolId/invitations/:id/revoke` | `teacher.manage`                               | `204`; `409` if not pending                                                                                                        |
| `GET /api/me/invitations`                            | —                                              | Pending, unexpired invitations for your Google-verified email                                                                      |
| `POST /api/me/invitations/:id/accept`                | —                                              | `204`; grants the role and profile. `404` not yours, `409` already answered/revoked, `410` expired                                 |
| `POST /api/me/invitations/:id/decline`               | —                                              | `204`                                                                                                                              |

Invitations expire after 14 days. No email is sent: tell the person to sign in with the invited address.

### Teacher access requests

| Method and path                                           | Permission       | Purpose                                                                                                 |
| --------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------- |
| `POST /api/access-requests`                               | —                | Body `{ schoolCode, message? }` → `201`. `404` unknown code, `409` pending already or already a teacher |
| `GET /api/me/access-requests`                             | —                | `{ requests }` you made                                                                                 |
| `GET /api/schools/:schoolId/access-requests?status=`      | `teacher.manage` | `{ requests }` for the school                                                                           |
| `POST /api/schools/:schoolId/access-requests/:id/approve` | `teacher.manage` | Grants TEACHER + profile. `404` if not this school's request, `409` if decided                          |
| `POST /api/schools/:schoolId/access-requests/:id/reject`  | `teacher.manage` |                                                                                                         |

Role grants, invitation and request decisions are recorded in the audit log.
