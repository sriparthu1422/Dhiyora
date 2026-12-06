import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { NextConfig } from 'next';

// Load the repository-root .env (Node's built-in loader). Next.js itself only reads apps/web/.env*.
const rootEnv = resolve(process.cwd(), '../../.env');
if (existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

// Server-side only. The browser always calls same-origin /api/*, which Next.js forwards to NestJS.
const apiUrl = process.env.API_URL ?? 'http://localhost:4000';

/**
 * Browser security headers for every page (S12-5, ADR 0015). The API sends its own (helmet), so
 * /api is left out. A strict script policy (CSP with nonces) needs every page rendered per request
 * and is planned for Sprint 21; this policy only stops framing, plugins and foreign <base> and form
 * targets, which affects no script. HSTS is set at the edge in production (Sprint 23).
 */
const securityHeaders = [
  {
    key: 'Content-Security-Policy',
    value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  },
  // Older browsers that ignore frame-ancestors.
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Live classes (Sprint 14, ADR 0017) use the camera, microphone and screen capture: allowed for
  // this site's own pages only, never for embedded frames from elsewhere. The browser still asks
  // each person first. Everything else stays switched off.
  {
    key: 'Permissions-Policy',
    value:
      'camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=(), usb=()',
  },
  // Google sign-in opens a popup that must be able to report back to this page.
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  experimental: {
    // Study-material uploads (Sprint 7) pass through the /api rewrite below. Next.js copies every
    // forwarded request body up to this size and cuts larger ones (default 10 MB), so it must
    // exceed the largest upload: 200 MB videos plus the multipart form overhead. The copy is held
    // in memory while the request is forwarded; production should route /api straight to the API
    // (Sprint 23, ADR 0009).
    proxyClientMaxBodySize: '201mb',
    // Forwarded /api requests are cut after 30 s by default — too short to upload a large video
    // on a slow school connection and store it.
    proxyTimeout: 5 * 60 * 1000,
  },
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
  headers() {
    return Promise.resolve([{ source: '/((?!api/).*)', headers: securityHeaders }]);
  },
  rewrites() {
    return [{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }];
  },
};

export default nextConfig;
