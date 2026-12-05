# 0005 — Google sign-in, server-side sessions and CSRF protection

- **Status:** Accepted
- **Date:** 2026-11-29
- **Source:** Dhiyora implementation plan, Phase 1.3; approved Layer 1 plan (Sprint 3, decision D4).

## Decision

### Sign-in

1. The web app shows the Google Identity Services "Sign in with Google" button (popup mode).
2. Google returns an **ID token**; the browser sends it to `POST /api/auth/google`.
3. The API verifies it with `google-auth-library`: signature (Google's public keys), issuer
   (`accounts.google.com`), expiry, and **audience = our `GOOGLE_CLIENT_ID`**. No client secret is used.
4. The email must be verified by Google.
5. Account lookup:
   - by Google subject ID (`sub`) — the stable identifier;
   - otherwise an existing Dhiyora account with the same email is **linked**, but only for Gmail and
     Google Workspace accounts (where Google confirms ongoing ownership of the address) and only if that
     account is not already linked to a different Google account;
   - otherwise a new account is created **with no roles**. Signing in grants no access by itself.

### Sessions

- Random 256-bit token in an **HttpOnly, SameSite=Lax, host-only** cookie (`dhiyora_session`),
  `Secure` in production. Only its **SHA-256 hash** is stored (`Session.tokenHash`).
- Absolute lifetime `SESSION_TTL_HOURS` (default 168 h). Validated against the database on every request,
  so logout/revocation takes effect immediately. Logout revokes only the current session.
- Signing in again in the same browser revokes the session that browser held (only after the new
  sign-in succeeds; a failed attempt never signs the user out).
- A global guard requires a valid session on every route unless it is marked `@Public()`.

### CSRF

In addition to SameSite cookies, every state-changing request (POST/PUT/PATCH/DELETE) must:

- carry an `Origin` equal to `WEB_ORIGIN` when the browser sends one, and
- echo the `dhiyora_csrf` cookie in the `X-CSRF-Token` header (double-submit token from `GET /api/auth/csrf`).

### Rate limiting

`@nestjs/throttler`: 300 requests/min per client by default; **10 sign-in attempts/min** per client.
~~The API trusts `X-Forwarded-For` from the local Next.js server (`trust proxy: loopback`).~~
Replaced by [ADR 0014](0014-trusted-client-address.md): Next.js passes on the browser's own header, so
the API now trusts no proxy unless `TRUST_PROXY` names one.

### Automated tests (D4)

`POST /api/auth/test-login` signs in a simulated verified identity. It responds 404 unless
`AUTH_TEST_MODE=true`, and the API refuses to start with `AUTH_TEST_MODE=true` in production.
API integration tests replace the Google verifier with a fake; no test calls Google.

## Consequences

- Google sign-in itself cannot be exercised by automated tests; it is verified manually.
- **Deployment requirement (Sprint 23):** the web server must be reachable only through a trusted proxy
  or load balancer that sets `X-Forwarded-For`; otherwise clients could spoof their IP to evade rate limits.
- Rate-limit counters are in memory (one API instance). Multiple instances will need shared storage (Redis).
- Account suspension, role checks and onboarding are added in Sprint 4.
