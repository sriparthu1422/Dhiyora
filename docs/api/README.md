# API

Base path: `/api`. The browser calls the API through the web origin (`http://localhost:3000/api/...`).
Contracts are defined in `packages/types` and validated with schemas in `packages/validation`.

## `GET /api/health`

Public. Reports whether the API and its dependencies are available.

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

`status` is `ok` or `degraded`; each check is `up` or `down`. Error details are logged server-side
and never returned in the response.

Contract: `HealthResponse` (`@dhiyora/types`), schema `healthResponseSchema` (`@dhiyora/validation`).
