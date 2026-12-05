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
  rewrites() {
    return [{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }];
  },
};

export default nextConfig;
