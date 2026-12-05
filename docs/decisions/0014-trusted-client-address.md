# 0014 — Trusted client address (X-Forwarded-For)

- **Status:** Accepted (the owner approved fixing the finding now, 2026-12-05)
- **Date:** 2026-12-05
- **Replaces:** the `trust proxy: loopback` rule in ADR 0005 (Rate limiting)

## Context

Per-address rate limits (the general limit, sign-in, joining by class code, uploads, exports) and
the address saved with sessions and audit entries use the client's address. The API used to trust
`X-Forwarded-For` from any loopback address, because requests arrive through the Next.js `/api`
forwarding on the same machine.

During Sprint 11 a probe showed that Next.js 16.4 passes on the browser's own `X-Forwarded-For`
unchanged. It adds no header of its own when forwarding to the API, and it does not give the web
server the browser's address. So a client could choose its address: a sign-in carrying
`X-Forwarded-For: 10.9.9.9` was recorded as 10.9.9.9. A client could have got around the
per-address limits by sending a new address with each request.

## Decision

- A new setting, `TRUST_PROXY`, says which proxies may state the client's address. It is validated at
  startup:
  - `false` (the default) trusts nobody, so the client is the address that connected;
  - a hop count from 1 to 10;
  - a comma-separated list of addresses, ranges, or the keywords `loopback`, `linklocal` and
    `uniquelocal`.
- `true` (trust every proxy) is refused, as is anything that is not an address, so the API does not
  start with an unsafe or mistyped value.
- The Next.js `/api` forwarding is never a trusted proxy, because it passes on whatever the browser
  sent.
- Integration tests set `TRUST_PROXY=loopback`. Supertest stands in for a trusted proxy, so tests
  can act as separate clients.
- No new dependency.

## Consequences

- **Development and the browser tests:** every request reaches the API from the web server on the same
  machine, so all clients share one address for rate limits. That was already true for any client
  that did not fake the header. The browser test run keeps its raised general limit
  (`RATE_LIMIT_PER_MINUTE=3000`).
- **Production (Sprint 23):**
  - Route `/api/*` straight to the API at the load balancer, as ADR 0009 already requires.
  - Set `TRUST_PROXY` to that load balancer, by hop count or address range. The load balancer must
    add the real client address to `X-Forwarded-For` itself.
  - If `/api` were left behind the Next.js forwarding, every user would share one rate-limit address.
    That is safe, but users would reach the limits too easily.
- **Tests:**
  - unit tests for the setting;
  - the existing integration suite (trusted proxy);
  - a Playwright test that sends a made-up `X-Forwarded-For` through the real browser → Next.js → API
    path and checks that the audit entry records the real address.
