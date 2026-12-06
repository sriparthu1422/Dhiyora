# 0015 — Layer 1 release hardening

- **Status:** Accepted (Sprint 12 plan, decisions S12-1 to S12-8 approved by the owner on 2026-12-05)
- **Date:** 2026-12-05
- **Source:** Phase 1.12 (LMS completion), `.claude/rules/release-gates.md` (Layer 1 gate) and the
  security tests in `.claude/rules/security.md`.

## Decisions

### S12-4: strict rate limits count per account

Rate limits used to count only per address (ADR 0005). With ADR 0014 the API no longer trusts a
forwarded address unless a proxy is configured. A school lab behind one internet address would then
share every limit. For example, 40 students joining a class in the same minute would share 10
attempts.

There are now two checks:

| Check                               | Runs                               | Counts per                                             | Applies to                                                         |
| ----------------------------------- | ---------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------ |
| `default` (`AddressThrottlerGuard`) | first, before CSRF and the session | address                                                | every route (`RATE_LIMIT_PER_MINUTE`, default 300); sign-in 10/min |
| `account` (`AccountThrottlerGuard`) | after the session is checked       | signed-in account (the address if nobody is signed in) | routes marked `@AccountRateLimit(...)`                             |

These routes count per account:

- joining by code: 10/min;
- uploads: 30/min;
- exports: 20/min;
- saving attendance: 60/min;
- suspending, reactivating and removing accounts: 30/min;
- answering quizzes: 120/min;
- notification read actions: 120/min.

The per-address general limit still applies to every request. A limit follows the account, so
changing address does not reset it. Sign-in stays per address because nobody is signed in yet.

### S12-5: browser security headers on every page

`next.config.ts` adds these headers to every page (not `/api`, which keeps helmet's headers):

- `Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`;
- `X-Frame-Options: DENY`;
- `X-Content-Type-Options: nosniff`;
- `Referrer-Policy: strict-origin-when-cross-origin`;
- a `Permissions-Policy` that turns off the camera, microphone, screen capture, location, payment
  and USB. Layer 2 (Sprint 14) must allow the camera, microphone and screen capture for this site
  (done: ADR 0017);
- `Cross-Origin-Opener-Policy: same-origin-allow-popups`, which the Google sign-in popup needs.

A strict script policy (CSP with per-request nonces) needs every page rendered per request, which
conflicts with Cache Components. Google sign-in also loads its own scripts. It is planned for
Sprint 21. HSTS is set at the edge when deployed (Sprint 23).

### S12-6: names sort alphabetically whatever their case

The name columns of `User`, `School`, `Class` and `Subject` use PostgreSQL's built-in ICU root
collation (`und-x-icu`). Migration `20261208090000_name_order` makes this change. The collation is
deterministic, so equality, unique constraints and searches behave as before. Only the order
changes ("adam", "Asha", "Bob", "carol"), and it is the same on every server, whatever the
database's default locale. Prisma does not track column collations, so `schema.prisma` is unchanged
and `prisma migrate diff` stays empty.

Removing a subject now asks for confirmation first.

### S12-1 to S12-3: release tests

- `e2e/release-gate.spec.ts` walks the Layer 1 release gate through the UI.
- `test/security/route-sweep.e2e-spec.ts` finds every route from the controllers' own metadata. It
  checks that:
  - every route except a reviewed list of 5 public ones answers 401 without a session;
  - every changing request answers 403 without the CSRF token.

  A new unprotected route fails this test.

- `test/security/injection.e2e-spec.ts` checks SQL injection strings in every search and filter, and
  that stored HTML is returned unchanged as JSON.
- `e2e/hardening.spec.ts` checks:
  - the page headers;
  - that HTML in a name is shown as text;
  - the subject confirmation;
  - every dashboard page at phone and tablet sizes.
- `pnpm db:backup-drill` backs up a database, restores it into a temporary one and compares every
  table's row count ([procedure](../testing/backup-and-restore.md)).

## Consequences

- No new dependencies and no new endpoints. One migration (collation only).
- **Sprint 14:** the `Permissions-Policy` must be widened for live classes (done: ADR 0017).
- **Sprint 21:** the strict CSP is still to come.
- **When more than one API instance runs:** rate-limit counters are still held in memory per API
  instance. Several instances will need shared storage (Redis).
