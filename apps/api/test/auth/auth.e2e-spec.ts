import { CSRF_COOKIE, CSRF_HEADER, SESSION_COOKIE } from '@dhiyora/types';
import { meResponseSchema } from '@dhiyora/validation';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { hashToken } from '../../src/auth/tokens.js';
import { seedDatabase } from '../../src/database/seed.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestApp, FakeGoogleVerifier } from '../app.js';
import { createTestPrisma, resetDatabase } from '../db.js';

type Agent = ReturnType<typeof request.agent>;

/** Extracts one cookie from a Set-Cookie response header. */
function getSetCookie(res: request.Response, name: string): string | undefined {
  const header = res.headers['set-cookie'] as unknown as string[] | undefined;
  return header?.find((c) => c.startsWith(`${name}=`));
}

function cookieValue(setCookie: string | undefined): string | undefined {
  return setCookie?.split(';')[0]?.split('=')[1];
}

describe('Authentication (integration, real PostgreSQL)', () => {
  let app: NestExpressApplication;
  let google: FakeGoogleVerifier;
  let prisma: PrismaClient;

  beforeAll(async () => {
    prisma = createTestPrisma();
    ({ app, google } = await createTestApp());
    google.register('teacher-cred', {
      email: 'Asha.Teacher@school.test',
      name: 'Asha Teacher',
      subject: 'google-teacher',
      hostedDomain: 'school.test',
    });
    google.register('student-cred', {
      email: 'ravi.student@school.test',
      name: 'Ravi Student',
      subject: 'google-student',
      hostedDomain: 'school.test',
    });
    google.register('unverified-cred', { email: 'nobody@gmail.com', emailVerified: false });
    google.register('admin-cred', {
      email: 'platform.admin@gmail.com',
      name: 'Platform Admin',
      subject: 'google-admin',
    });
    google.register('admin-other-account-cred', {
      email: 'platform.admin@gmail.com',
      subject: 'google-admin-impostor',
    });
    google.register('consumer-cred', {
      email: 'person@yahoo.example',
      subject: 'google-consumer',
    });
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  let clientNumber = 0;

  /**
   * New browser-like client with a CSRF token already issued. Each client gets its own IP
   * (X-Forwarded-For from the trusted local proxy), as separate users would.
   */
  async function client(): Promise<{ agent: Agent; csrf: string }> {
    clientNumber += 1;
    const agent = request
      .agent(app.getHttpServer())
      .set('X-Forwarded-For', `10.0.${Math.floor(clientNumber / 250)}.${(clientNumber % 250) + 1}`);
    const res = await agent.get('/api/auth/csrf').expect(200);
    return { agent, csrf: (res.body as { csrfToken: string }).csrfToken };
  }

  async function signIn(credential: string) {
    const { agent, csrf } = await client();
    const res = await agent.post('/api/auth/google').set(CSRF_HEADER, csrf).send({ credential });
    return { agent, csrf, res };
  }

  describe('CSRF token', () => {
    it('issues a readable CSRF cookie and returns the same token', async () => {
      const res = await request(app.getHttpServer()).get('/api/auth/csrf').expect(200);
      const cookie = getSetCookie(res, CSRF_COOKIE);
      expect(cookie).toBeDefined();
      expect(cookie).not.toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Strict/i);
      expect(cookieValue(cookie)).toBe((res.body as { csrfToken: string }).csrfToken);
    });

    it('rejects sign-in without a CSRF token (403)', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/google')
        .send({ credential: 'teacher-cred' })
        .expect(403);
      expect(await prisma.user.count()).toBe(0);
    });

    it('rejects a CSRF header that does not match the cookie (403)', async () => {
      const { agent } = await client();
      await agent
        .post('/api/auth/google')
        .set(CSRF_HEADER, 'A'.repeat(43))
        .send({ credential: 'teacher-cred' })
        .expect(403);
    });

    it('rejects a request from another origin (403)', async () => {
      const { agent, csrf } = await client();
      await agent
        .post('/api/auth/google')
        .set(CSRF_HEADER, csrf)
        .set('Origin', 'https://evil.example')
        .send({ credential: 'teacher-cred' })
        .expect(403);
    });

    it('accepts a request from the Dhiyora web origin', async () => {
      const { agent, csrf } = await client();
      await agent
        .post('/api/auth/google')
        .set(CSRF_HEADER, csrf)
        .set('Origin', 'http://localhost:3000')
        .send({ credential: 'teacher-cred' })
        .expect(200);
    });
  });

  describe('Google sign-in', () => {
    it('AUTH-01 (API): a teacher signs in, gets a secure session and their own identity', async () => {
      const { agent, res } = await signIn('teacher-cred');
      expect(res.status).toBe(200);

      const cookie = getSetCookie(res, SESSION_COOKIE);
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Lax/i);
      expect(cookie).toMatch(/Path=\//);
      expect(cookie).toMatch(/Expires=/);

      const me = await agent.get('/api/auth/me').expect(200);
      const { user } = meResponseSchema.parse(me.body);
      expect(user).toMatchObject({ email: 'asha.teacher@school.test', name: 'Asha Teacher' });
      // Signing in grants no roles by itself (roles come from approval/invitations, Sprint 4).
      expect(user.roles).toEqual([]);
    });

    it('AUTH-02 (API): a student signs in and sees only their own identity', async () => {
      await signIn('teacher-cred');
      const { agent } = await signIn('student-cred');
      const me = await agent.get('/api/auth/me').expect(200);
      expect(meResponseSchema.parse(me.body).user.email).toBe('ravi.student@school.test');
    });

    it('creates one user and stores the Google subject ID', async () => {
      await signIn('teacher-cred');
      await signIn('teacher-cred');
      expect(await prisma.user.count()).toBe(1);
      const account = await prisma.externalAccount.findFirstOrThrow();
      expect(account).toMatchObject({ provider: 'GOOGLE', providerSubject: 'google-teacher' });
    });

    it('stores only a hash of the session token', async () => {
      const { res } = await signIn('teacher-cred');
      const token = cookieValue(getSetCookie(res, SESSION_COOKIE))!;
      const session = await prisma.session.findFirstOrThrow();
      expect(session.tokenHash).toBe(hashToken(token));
      expect(session.tokenHash).not.toContain(token);
      expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now());
    });

    it('links the seeded platform admin on first Google sign-in (no duplicate account)', async () => {
      await seedDatabase(prisma, { adminEmail: 'platform.admin@gmail.com' });
      const { agent, res } = await signIn('admin-cred');
      expect(res.status).toBe(200);
      const me = await agent.get('/api/auth/me').expect(200);
      expect(meResponseSchema.parse(me.body).user.roles).toEqual([
        { role: 'ADMIN', schoolId: null },
      ]);
      expect(await prisma.user.count()).toBe(1);
    });

    it('refuses a second Google account claiming an already-linked email (403)', async () => {
      await signIn('admin-cred');
      const { res } = await signIn('admin-other-account-cred');
      expect(res.status).toBe(403);
      expect(await prisma.externalAccount.count()).toBe(1);
    });

    it('refuses to auto-link an existing account for a non-Gmail, non-Workspace identity', async () => {
      await prisma.user.create({ data: { email: 'person@yahoo.example', name: 'Existing' } });
      const { res } = await signIn('consumer-cred');
      expect(res.status).toBe(403);
      expect(await prisma.externalAccount.count()).toBe(0);
    });

    it('refuses an unverified Google email (403) and creates nothing', async () => {
      const { res } = await signIn('unverified-cred');
      expect(res.status).toBe(403);
      expect(await prisma.user.count()).toBe(0);
      expect(await prisma.session.count()).toBe(0);
    });

    it('rejects an invalid Google credential (401)', async () => {
      const { res } = await signIn('forged-token');
      expect(res.status).toBe(401);
      expect(getSetCookie(res, SESSION_COOKIE)).toBeUndefined();
    });

    it('rejects a malformed request body (400)', async () => {
      const { agent, csrf } = await client();
      await agent.post('/api/auth/google').set(CSRF_HEADER, csrf).send({}).expect(400);
    });
  });

  describe('protected endpoints and sessions', () => {
    it('AUTH-03: rejects requests without a session (401)', async () => {
      await request(app.getHttpServer()).get('/api/auth/me').expect(401);
    });

    it('AUTH-03: rejects an unknown session token and clears the cookie', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', `${SESSION_COOKIE}=${'x'.repeat(43)}`)
        .expect(401);
      expect(getSetCookie(res, SESSION_COOKIE)).toMatch(/Expires=Thu, 01 Jan 1970/);
    });

    it('AUTH-05: after logout the session is revoked and cannot access protected APIs', async () => {
      const { agent, csrf, res } = await signIn('teacher-cred');
      const token = cookieValue(getSetCookie(res, SESSION_COOKIE))!;

      await agent.post('/api/auth/logout').set(CSRF_HEADER, csrf).expect(204);
      const session = await prisma.session.findFirstOrThrow();
      expect(session.revokedAt).not.toBeNull();

      // Replaying the old cookie (e.g. a stolen copy) is rejected.
      await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', `${SESSION_COOKIE}=${token}`)
        .expect(401);
    });

    it('requires a CSRF token to log out', async () => {
      const { agent } = await signIn('teacher-cred');
      await agent.post('/api/auth/logout').expect(403);
      await agent.get('/api/auth/me').expect(200);
    });

    it('rejects an expired session (401)', async () => {
      const { agent } = await signIn('teacher-cred');
      await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
      await agent.get('/api/auth/me').expect(401);
    });

    it('keeps other sessions of the same user active after one logs out', async () => {
      const first = await signIn('teacher-cred');
      const second = await signIn('teacher-cred');
      await first.agent.post('/api/auth/logout').set(CSRF_HEADER, first.csrf).expect(204);
      await second.agent.get('/api/auth/me').expect(200);
    });

    it('ends the previous session when the same browser signs in with another account', async () => {
      const { agent, csrf, res } = await signIn('student-cred');
      const studentToken = cookieValue(getSetCookie(res, SESSION_COOKIE))!;

      await agent
        .post('/api/auth/google')
        .set(CSRF_HEADER, csrf)
        .send({ credential: 'teacher-cred' })
        .expect(200);

      const me = await agent.get('/api/auth/me').expect(200);
      expect(meResponseSchema.parse(me.body).user.email).toBe('asha.teacher@school.test');
      const old = await prisma.session.findUniqueOrThrow({
        where: { tokenHash: hashToken(studentToken) },
      });
      expect(old.revokedAt).not.toBeNull();
      await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', `${SESSION_COOKIE}=${studentToken}`)
        .expect(401);
      expect(await prisma.session.count({ where: { revokedAt: null } })).toBe(1);
    });

    it('ends the previous session when the same account signs in again', async () => {
      const { agent, csrf } = await signIn('teacher-cred');
      await agent
        .post('/api/auth/google')
        .set(CSRF_HEADER, csrf)
        .send({ credential: 'teacher-cred' })
        .expect(200);
      expect(await prisma.session.count()).toBe(2);
      expect(await prisma.session.count({ where: { revokedAt: null } })).toBe(1);
      await agent.get('/api/auth/me').expect(200);
    });

    it('keeps the current session when a new sign-in attempt fails', async () => {
      const { agent, csrf } = await signIn('teacher-cred');
      await agent
        .post('/api/auth/google')
        .set(CSRF_HEADER, csrf)
        .send({ credential: 'forged-token' })
        .expect(401);
      await agent
        .post('/api/auth/google')
        .set(CSRF_HEADER, csrf)
        .send({ credential: 'unverified-cred' })
        .expect(403);
      await agent.get('/api/auth/me').expect(200);
      expect(await prisma.session.count({ where: { revokedAt: null } })).toBe(1);
    });

    it('does not let a sign-in revoke a session it does not hold', async () => {
      const victim = await signIn('student-cred');
      // A different browser signs in: the victim's session must be untouched.
      await signIn('teacher-cred');
      await victim.agent.get('/api/auth/me').expect(200);
    });

    it('keeps the health check public', async () => {
      await request(app.getHttpServer()).get('/api/health').expect(200);
    });

    it('sends security headers', async () => {
      const res = await request(app.getHttpServer()).get('/api/health');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-powered-by']).toBeUndefined();
    });
  });

  describe('test-only sign-in (AUTH_TEST_MODE)', () => {
    it('signs in a simulated verified identity when test mode is on', async () => {
      const { agent, csrf } = await client();
      await agent
        .post('/api/auth/test-login')
        .set(CSRF_HEADER, csrf)
        .send({ email: 'e2e@school.test', name: 'E2E User' })
        .expect(200);
      const me = await agent.get('/api/auth/me').expect(200);
      expect(meResponseSchema.parse(me.body).user.email).toBe('e2e@school.test');
    });

    it('still requires a CSRF token', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/test-login')
        .send({ email: 'e2e@school.test', name: 'E2E' })
        .expect(403);
    });
  });
});

describe('Sign-in rate limiting (integration)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    ({ app } = await createTestApp());
  });

  afterAll(async () => {
    await app.close();
  });

  it('limits sign-in attempts to 10 per minute per client (429 after that)', async () => {
    const agent = request.agent(app.getHttpServer());
    const csrf = ((await agent.get('/api/auth/csrf')).body as { csrfToken: string }).csrfToken;
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      const res = await agent
        .post('/api/auth/google')
        .set(CSRF_HEADER, csrf)
        .send({ credential: 'unknown' });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});
