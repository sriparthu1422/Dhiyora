import { CSRF_HEADER } from '@dhiyora/types';
import { RequestMethod } from '@nestjs/common';
// Not exported from the main entry; the route decorators store their metadata under these keys.
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { ModulesContainer } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { CSRF_EXEMPT_KEY, IS_PUBLIC_KEY } from '../../src/auth/decorators.js';
import { seedDatabase } from '../../src/database/seed.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestApp } from '../app.js';
import { createTestPrisma, resetDatabase } from '../db.js';

/**
 * S12-3: every API route, found from the controllers themselves, is checked. A route added later
 * without protection fails this test.
 *
 * - Without a session, every route except the listed public ones answers 401.
 * - A changing request (POST, PUT, PATCH, DELETE) without the CSRF token answers 403, even when
 *   signed in. The only exceptions are signed webhooks, which answer 401 without their
 *   signature.
 */

/** The only routes anyone may call without signing in. Keep this list short and reviewed. */
const PUBLIC_ROUTES = [
  'GET /api/auth/csrf', // the CSRF token for the sign-in form
  'POST /api/auth/google', // Google sign-in (rate-limited per address)
  'POST /api/auth/test-login', // automated tests only; 404 unless AUTH_TEST_MODE
  'GET /api/health', // load balancer check, no data
  'GET /api/files/local/:token', // short-lived signed file link (local storage driver only)
  'POST /api/live/webhook', // LiveKit's webhook; refused unless signed with our secret (S13-5)
].sort();

/**
 * Server-to-server webhooks without a CSRF token (@SignedWebhook). Each must check its own
 * signature: without one it answers 401, even with a browser session.
 */
const CSRF_EXEMPT_ROUTES = ['POST /api/live/webhook'];

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

interface Route {
  method: string;
  path: string;
  isPublic: boolean;
  csrfExempt: boolean;
}

function joinPath(...parts: string[]): string {
  return `/${parts
    .flatMap((part) => part.split('/'))
    .filter(Boolean)
    .join('/')}`;
}

/** Every route of every controller, from Nest's own route metadata. */
function discoverRoutes(app: NestExpressApplication): Route[] {
  const routes: Route[] = [];
  for (const module of app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype as (new (...args: never[]) => object) | null;
      if (!controller) continue;
      const base = Reflect.getMetadata(PATH_METADATA, controller) as string | string[] | undefined;
      const classPublic = Reflect.getMetadata(IS_PUBLIC_KEY, controller) === true;
      const prototype = controller.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(prototype)) {
        const handler = prototype[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
        const path = Reflect.getMetadata(PATH_METADATA, handler) as string | string[] | undefined;
        if (method === undefined || path === undefined) continue;
        for (const basePath of [base ?? ''].flat()) {
          for (const handlerPath of [path].flat()) {
            routes.push({
              method: RequestMethod[method],
              path: joinPath('api', basePath, handlerPath),
              isPublic: classPublic || Reflect.getMetadata(IS_PUBLIC_KEY, handler) === true,
              csrfExempt: Reflect.getMetadata(CSRF_EXEMPT_KEY, handler) === true,
            });
          }
        }
      }
    }
  }
  return routes;
}

/** A concrete URL: every `:param` becomes an id that does not exist. */
function concrete(path: string): string {
  return path.replace(/:[A-Za-z]+/g, 'cmswept00000000000000000');
}

describe('S12-3 route sweep: sign-in and CSRF on every route (integration)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaClient;
  let routes: Route[];
  let address = 0;
  /** A different client address per request, so the sweep never meets the general rate limit. */
  const nextAddress = () => {
    address += 1;
    return `10.60.${Math.floor(address / 250)}.${(address % 250) + 1}`;
  };

  beforeAll(async () => {
    prisma = createTestPrisma();
    ({ app } = await createTestApp());
    await resetDatabase(prisma);
    await seedDatabase(prisma, { adminEmail: 'platform.admin@school.test' });
    routes = discoverRoutes(app);
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  it('finds the whole API', () => {
    expect(routes.length).toBeGreaterThan(80);
    expect(new Set(routes.map((r) => `${r.method} ${r.path}`)).size).toBe(routes.length);
  });

  it('allows exactly the reviewed public routes without signing in', () => {
    const publicRoutes = routes.filter((r) => r.isPublic).map((r) => `${r.method} ${r.path}`);
    expect(publicRoutes.sort()).toEqual(PUBLIC_ROUTES);
  });

  it('exempts only the reviewed signed webhooks from the CSRF check', () => {
    const exempt = routes.filter((r) => r.csrfExempt).map((r) => `${r.method} ${r.path}`);
    expect(exempt.sort()).toEqual(CSRF_EXEMPT_ROUTES);
  });

  it('answers 401 to every other route without a session', async () => {
    const agent = request.agent(app.getHttpServer());
    const csrf = (
      (await agent.get('/api/auth/csrf').set('X-Forwarded-For', nextAddress())).body as {
        csrfToken: string;
      }
    ).csrfToken;
    const failures: string[] = [];
    for (const route of routes.filter((r) => !r.isPublic)) {
      const call = agent[route.method.toLowerCase() as 'get'](concrete(route.path))
        .set('X-Forwarded-For', nextAddress())
        .set(CSRF_HEADER, csrf);
      const response = await (SAFE_METHODS.has(route.method) ? call : call.send({}));
      if (response.status !== 401)
        failures.push(`${route.method} ${route.path} → ${response.status}`);
    }
    expect(failures).toEqual([]);
  });

  it('answers 403 to every changing request without the CSRF token, even when signed in', async () => {
    const agent = request.agent(app.getHttpServer());
    const csrf = (
      (await agent.get('/api/auth/csrf').set('X-Forwarded-For', nextAddress())).body as {
        csrfToken: string;
      }
    ).csrfToken;
    await agent
      .post('/api/auth/test-login')
      .set('X-Forwarded-For', nextAddress())
      .set(CSRF_HEADER, csrf)
      .send({ email: 'platform.admin@school.test', name: 'Admin' })
      .expect(200);

    const failures: string[] = [];
    for (const route of routes.filter((r) => !SAFE_METHODS.has(r.method))) {
      // No CSRF header; the CSRF cookie is still sent, as a forged cross-site form would.
      const response = await agent[route.method.toLowerCase() as 'post'](concrete(route.path))
        .set('X-Forwarded-For', nextAddress())
        .send({});
      // A signed webhook answers 401 instead: no signature, so it is refused all the same.
      const expected = route.csrfExempt ? 401 : 403;
      if (response.status !== expected)
        failures.push(`${route.method} ${route.path} → ${response.status}`);
    }
    expect(failures).toEqual([]);

    // And from another site, even with the token.
    const crossSite = await agent
      .post('/api/auth/logout')
      .set('X-Forwarded-For', nextAddress())
      .set('Origin', 'https://evil.example')
      .set(CSRF_HEADER, csrf)
      .send({});
    expect(crossSite.status).toBe(403);
  });
});
