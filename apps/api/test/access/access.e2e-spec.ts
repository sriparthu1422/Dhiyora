import { CSRF_HEADER } from '@dhiyora/types';
import type { MyAccessResponse, MyInvitationsResponse, ProfileResponse } from '@dhiyora/types';
import { meResponseSchema } from '@dhiyora/validation';
import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { RequirePermission } from '../../src/access/require-permission.decorator.js';
import { AppModule } from '../../src/app.module.js';
import { seedDatabase } from '../../src/database/seed.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { setupApp } from '../../src/setup-app.js';
import { createTestPrisma, resetDatabase } from '../db.js';
import { createSchool } from '../factories.js';

/** Test-only endpoints protected exactly like real teacher/student/admin endpoints will be. */
@Controller('test-probe/schools/:schoolId')
class PermissionProbeController {
  @Post('teacher-only')
  @HttpCode(200)
  @RequirePermission('class.create', { schoolParam: 'schoolId' })
  teacherOnly(@Param('schoolId') schoolId: string) {
    return { ok: true, schoolId };
  }

  @Get('student-only')
  @RequirePermission('assignment.submit', { schoolParam: 'schoolId' })
  studentOnly() {
    return { ok: true };
  }

  @Get('admin-only')
  @RequirePermission('audit.view', { schoolParam: 'schoolId' })
  adminOnly() {
    return { ok: true };
  }
}

const PLATFORM_ADMIN = 'platform.admin@school.test';

describe('Roles, permissions and onboarding (integration, real PostgreSQL)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaClient;
  let schoolA: { id: string; code: string };
  let schoolB: { id: string; code: string };
  let clientNumber = 0;

  beforeAll(async () => {
    prisma = createTestPrisma();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [PermissionProbeController],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    await seedDatabase(prisma, { adminEmail: PLATFORM_ADMIN });
    schoolA = await createSchool(prisma, 'School A');
    schoolB = await createSchool(prisma, 'School B');
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  /** Signs in (test mode) as a separate browser and returns helpers for that user. */
  async function login(email: string, name = email.split('@')[0]!) {
    clientNumber += 1;
    const agent = request
      .agent(app.getHttpServer())
      .set('X-Forwarded-For', `10.1.${Math.floor(clientNumber / 250)}.${(clientNumber % 250) + 1}`);
    const csrf = ((await agent.get('/api/auth/csrf')).body as { csrfToken: string }).csrfToken;
    await agent
      .post('/api/auth/test-login')
      .set(CSRF_HEADER, csrf)
      .send({ email, name })
      .expect(200);
    return {
      agent,
      get: (path: string) => agent.get(`/api${path}`),
      post: (path: string, body?: object) =>
        agent
          .post(`/api${path}`)
          .set(CSRF_HEADER, csrf)
          .send(body ?? {}),
      patch: (path: string, body: object) =>
        agent.patch(`/api${path}`).set(CSRF_HEADER, csrf).send(body),
      roles: async () => meResponseSchema.parse((await agent.get('/api/auth/me')).body).user.roles,
    };
  }
  type Client = Awaited<ReturnType<typeof login>>;

  /** Invites `email` to `schoolId` with `role` as `inviter`, then accepts as that user. */
  async function joinViaInvitation(
    inviter: Client,
    schoolId: string,
    email: string,
    role: 'ADMIN' | 'TEACHER',
  ) {
    await inviter.post(`/schools/${schoolId}/invitations`, { email, role }).expect(201);
    const user = await login(email);
    const { invitations } = (await user.get('/me/invitations').expect(200))
      .body as MyInvitationsResponse;
    await user.post(`/me/invitations/${invitations[0]!.id}/accept`).expect(204);
    return user;
  }

  describe('server-side permission enforcement', () => {
    it('AUTH-04: a student cannot use teacher-only operations (403)', async () => {
      const admin = await login(PLATFORM_ADMIN);
      const teacher = await joinViaInvitation(admin, schoolA.id, 'teacher@school.test', 'TEACHER');
      const studentUser = await prisma.user.create({
        data: { email: 'student@school.test', name: 'S' },
      });
      await prisma.$transaction(async (tx) => {
        const role = await tx.role.findUniqueOrThrow({ where: { name: 'STUDENT' } });
        await tx.userRole.create({
          data: { userId: studentUser.id, roleId: role.id, schoolId: schoolA.id },
        });
      });
      const student = await login('student@school.test');

      await student.post(`/test-probe/schools/${schoolA.id}/teacher-only`).expect(403);
      await student.get(`/test-probe/schools/${schoolA.id}/student-only`).expect(200);
      await teacher.post(`/test-probe/schools/${schoolA.id}/teacher-only`).expect(200);
    });

    it('a teacher has no teacher permissions in another school', async () => {
      const admin = await login(PLATFORM_ADMIN);
      const teacher = await joinViaInvitation(admin, schoolA.id, 'teacher@school.test', 'TEACHER');
      await teacher.post(`/test-probe/schools/${schoolB.id}/teacher-only`).expect(403);
    });

    it('a signed-in user without any role is refused (403)', async () => {
      const nobody = await login('nobody@school.test');
      await nobody.post(`/test-probe/schools/${schoolA.id}/teacher-only`).expect(403);
      await nobody.get(`/test-probe/schools/${schoolA.id}/admin-only`).expect(403);
    });

    it('the platform admin holds admin permissions in every school, but not teaching ones', async () => {
      const admin = await login(PLATFORM_ADMIN);
      await admin.get(`/test-probe/schools/${schoolB.id}/admin-only`).expect(200);
      await admin.post(`/test-probe/schools/${schoolB.id}/teacher-only`).expect(403);
    });

    it('requires a session before checking permissions (401)', async () => {
      await request(app.getHttpServer())
        .get(`/api/test-probe/schools/${schoolA.id}/admin-only`)
        .expect(401);
    });
  });

  describe('suspended accounts', () => {
    it('ends the session of a suspended user on their next request (403)', async () => {
      const user = await login('soon.suspended@school.test');
      await user.get('/auth/me').expect(200);
      await prisma.user.update({
        where: { email: 'soon.suspended@school.test' },
        data: { status: 'SUSPENDED' },
      });

      const res = await user.get('/auth/me').expect(403);
      expect(res.headers['set-cookie']?.toString()).toMatch(/dhiyora_session=;/);
      const userSessions = await prisma.session.findMany({
        where: { user: { email: 'soon.suspended@school.test' } },
      });
      expect(userSessions.every((s) => s.revokedAt !== null)).toBe(true);
    });

    it('refuses sign-in to a suspended user (403) and creates no session', async () => {
      await prisma.user.create({
        data: { email: 'suspended@school.test', name: 'S', status: 'SUSPENDED' },
      });
      const agent = request.agent(app.getHttpServer()).set('X-Forwarded-For', '10.9.9.9');
      const csrf = ((await agent.get('/api/auth/csrf')).body as { csrfToken: string }).csrfToken;
      await agent
        .post('/api/auth/test-login')
        .set(CSRF_HEADER, csrf)
        .send({ email: 'suspended@school.test', name: 'S' })
        .expect(403);
      expect(
        await prisma.session.count({ where: { user: { email: 'suspended@school.test' } } }),
      ).toBe(0);
    });
  });

  describe('invitations', () => {
    it('platform admin invites a teacher; the teacher accepts and gets the role and a profile', async () => {
      const admin = await login(PLATFORM_ADMIN);
      const created = await admin
        .post(`/schools/${schoolA.id}/invitations`, {
          email: 'New.Teacher@School.TEST',
          role: 'TEACHER',
        })
        .expect(201);
      expect(created.body).toMatchObject({
        email: 'new.teacher@school.test',
        role: 'TEACHER',
        status: 'PENDING',
      });
      const expiresInDays =
        (Date.parse((created.body as { expiresAt: string }).expiresAt) - Date.now()) / 86_400_000;
      expect(expiresInDays).toBeGreaterThan(13.9);
      expect(expiresInDays).toBeLessThanOrEqual(14);

      const teacher = await login('new.teacher@school.test');
      expect(await teacher.roles()).toEqual([]);
      const { invitations } = (await teacher.get('/me/invitations').expect(200))
        .body as MyInvitationsResponse;
      expect(invitations).toHaveLength(1);
      expect(invitations[0]).toMatchObject({
        role: 'TEACHER',
        school: { id: schoolA.id, name: 'School A' },
      });

      await teacher.post(`/me/invitations/${invitations[0]!.id}/accept`).expect(204);
      expect(await teacher.roles()).toEqual([{ role: 'TEACHER', schoolId: schoolA.id }]);
      expect(await prisma.teacherProfile.count({ where: { schoolId: schoolA.id } })).toBe(1);
      expect((await teacher.get('/me/invitations')).body).toEqual({ invitations: [] });

      const actions = (await prisma.auditLog.findMany({ orderBy: { createdAt: 'asc' } })).map(
        (l) => l.action,
      );
      expect(actions).toEqual(['invitation.create', 'invitation.accept', 'role.grant']);
    });

    it('a school admin can invite teachers and admins to their school only', async () => {
      const platform = await login(PLATFORM_ADMIN);
      const schoolAdmin = await joinViaInvitation(
        platform,
        schoolA.id,
        'head@school.test',
        'ADMIN',
      );
      expect(await schoolAdmin.roles()).toEqual([{ role: 'ADMIN', schoolId: schoolA.id }]);

      await schoolAdmin
        .post(`/schools/${schoolA.id}/invitations`, { email: 't@school.test', role: 'TEACHER' })
        .expect(201);
      await schoolAdmin
        .post(`/schools/${schoolA.id}/invitations`, { email: 'a@school.test', role: 'ADMIN' })
        .expect(201);
      await schoolAdmin
        .post(`/schools/${schoolB.id}/invitations`, { email: 'x@school.test', role: 'TEACHER' })
        .expect(403);
      await schoolAdmin.get(`/schools/${schoolB.id}/invitations`).expect(403);
    });

    it('teachers and users without roles cannot invite (403)', async () => {
      const platform = await login(PLATFORM_ADMIN);
      const teacher = await joinViaInvitation(
        platform,
        schoolA.id,
        'teacher@school.test',
        'TEACHER',
      );
      await teacher
        .post(`/schools/${schoolA.id}/invitations`, { email: 'z@school.test', role: 'TEACHER' })
        .expect(403);
      const nobody = await login('nobody@school.test');
      await nobody
        .post(`/schools/${schoolA.id}/invitations`, { email: 'z@school.test', role: 'TEACHER' })
        .expect(403);
    });

    it('rejects student invitations at school level and invalid input (400)', async () => {
      const admin = await login(PLATFORM_ADMIN);
      await admin
        .post(`/schools/${schoolA.id}/invitations`, { email: 's@school.test', role: 'STUDENT' })
        .expect(400);
      await admin
        .post(`/schools/${schoolA.id}/invitations`, { email: 'not-an-email', role: 'TEACHER' })
        .expect(400);
    });

    it('rejects a duplicate pending invitation and inviting an existing member (409)', async () => {
      const admin = await login(PLATFORM_ADMIN);
      await admin
        .post(`/schools/${schoolA.id}/invitations`, { email: 'dup@school.test', role: 'TEACHER' })
        .expect(201);
      await admin
        .post(`/schools/${schoolA.id}/invitations`, { email: 'dup@school.test', role: 'TEACHER' })
        .expect(409);
      await joinViaInvitation(admin, schoolA.id, 'member@school.test', 'TEACHER');
      await admin
        .post(`/schools/${schoolA.id}/invitations`, {
          email: 'member@school.test',
          role: 'TEACHER',
        })
        .expect(409);
    });

    it('returns 404 for an unknown school (platform admin)', async () => {
      const admin = await login(PLATFORM_ADMIN);
      await admin
        .post('/schools/does-not-exist/invitations', { email: 'a@school.test', role: 'TEACHER' })
        .expect(404);
    });

    it('an invitation cannot be seen or accepted by someone else (404)', async () => {
      const admin = await login(PLATFORM_ADMIN);
      const res = await admin
        .post(`/schools/${schoolA.id}/invitations`, { email: 'right@school.test', role: 'TEACHER' })
        .expect(201);
      const id = (res.body as { id: string }).id;
      const wrong = await login('wrong@school.test');
      expect((await wrong.get('/me/invitations')).body).toEqual({ invitations: [] });
      await wrong.post(`/me/invitations/${id}/accept`).expect(404);
      expect(await wrong.roles()).toEqual([]);
    });

    it('refuses to accept an invitation twice (409)', async () => {
      const admin = await login(PLATFORM_ADMIN);
      await admin
        .post(`/schools/${schoolA.id}/invitations`, { email: 'twice@school.test', role: 'TEACHER' })
        .expect(201);
      const user = await login('twice@school.test');
      const id = ((await user.get('/me/invitations')).body as MyInvitationsResponse).invitations[0]!
        .id;
      await user.post(`/me/invitations/${id}/accept`).expect(204);
      await user.post(`/me/invitations/${id}/accept`).expect(409);
    });

    it('marks an expired invitation EXPIRED and refuses it (410)', async () => {
      const admin = await login(PLATFORM_ADMIN);
      const res = await admin
        .post(`/schools/${schoolA.id}/invitations`, { email: 'late@school.test', role: 'TEACHER' })
        .expect(201);
      const id = (res.body as { id: string }).id;
      await prisma.invitation.update({
        where: { id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const user = await login('late@school.test');
      expect((await user.get('/me/invitations')).body).toEqual({ invitations: [] });
      await user.post(`/me/invitations/${id}/accept`).expect(410);
      expect((await prisma.invitation.findUniqueOrThrow({ where: { id } })).status).toBe('EXPIRED');
      expect(await user.roles()).toEqual([]);
    });

    it('a revoked invitation cannot be accepted (409)', async () => {
      const admin = await login(PLATFORM_ADMIN);
      const res = await admin
        .post(`/schools/${schoolA.id}/invitations`, { email: 'rev@school.test', role: 'TEACHER' })
        .expect(201);
      const id = (res.body as { id: string }).id;
      await admin.post(`/schools/${schoolA.id}/invitations/${id}/revoke`).expect(204);
      const user = await login('rev@school.test');
      await user.post(`/me/invitations/${id}/accept`).expect(409);
      expect(await user.roles()).toEqual([]);
    });

    it('declining grants no role and is recorded', async () => {
      const admin = await login(PLATFORM_ADMIN);
      await admin
        .post(`/schools/${schoolA.id}/invitations`, { email: 'no@school.test', role: 'TEACHER' })
        .expect(201);
      const user = await login('no@school.test');
      const id = ((await user.get('/me/invitations')).body as MyInvitationsResponse).invitations[0]!
        .id;
      await user.post(`/me/invitations/${id}/decline`).expect(204);
      expect(await user.roles()).toEqual([]);
      expect(await prisma.auditLog.count({ where: { action: 'invitation.decline' } })).toBe(1);
    });
  });

  describe('teacher access requests', () => {
    it('a user requests teacher access with the school code; a school admin approves', async () => {
      const platform = await login(PLATFORM_ADMIN);
      const schoolAdmin = await joinViaInvitation(
        platform,
        schoolA.id,
        'head@school.test',
        'ADMIN',
      );
      const applicant = await login('applicant@school.test');

      const created = await applicant
        .post('/access-requests', {
          schoolCode: schoolA.code.toUpperCase(),
          message: 'I teach maths',
        })
        .expect(201);
      expect(created.body).toMatchObject({
        status: 'PENDING',
        role: 'TEACHER',
        school: { id: schoolA.id },
      });
      await applicant.post('/access-requests', { schoolCode: schoolA.code }).expect(409);

      const pending = await schoolAdmin
        .get(`/schools/${schoolA.id}/access-requests?status=PENDING`)
        .expect(200);
      expect((pending.body as { requests: unknown[] }).requests).toHaveLength(1);
      const id = (created.body as { id: string }).id;

      await schoolAdmin.post(`/schools/${schoolA.id}/access-requests/${id}/approve`).expect(201);
      expect(await applicant.roles()).toEqual([{ role: 'TEACHER', schoolId: schoolA.id }]);
      await schoolAdmin.post(`/schools/${schoolA.id}/access-requests/${id}/approve`).expect(409);
      expect(await prisma.auditLog.count({ where: { action: 'access_request.approve' } })).toBe(1);
      expect(
        await prisma.auditLog.count({ where: { action: 'role.grant', entityId: { not: '' } } }),
      ).toBe(2);
    });

    it('rejecting grants no role', async () => {
      const platform = await login(PLATFORM_ADMIN);
      const applicant = await login('applicant@school.test');
      const id = (
        (await applicant.post('/access-requests', { schoolCode: schoolA.code }).expect(201))
          .body as { id: string }
      ).id;
      await platform.post(`/schools/${schoolA.id}/access-requests/${id}/reject`).expect(201);
      expect(await applicant.roles()).toEqual([]);
      const mine = (await applicant.get('/me/access-requests').expect(200)).body as {
        requests: { status: string }[];
      };
      expect(mine.requests[0]?.status).toBe('REJECTED');
    });

    it('an admin of another school cannot see or decide the request (403/404)', async () => {
      const platform = await login(PLATFORM_ADMIN);
      const adminB = await joinViaInvitation(platform, schoolB.id, 'headb@school.test', 'ADMIN');
      const applicant = await login('applicant@school.test');
      const id = (
        (await applicant.post('/access-requests', { schoolCode: schoolA.code }).expect(201))
          .body as { id: string }
      ).id;

      await adminB.get(`/schools/${schoolA.id}/access-requests`).expect(403);
      await adminB.post(`/schools/${schoolA.id}/access-requests/${id}/approve`).expect(403);
      // Using their own school in the URL does not reach School A's request.
      await adminB.post(`/schools/${schoolB.id}/access-requests/${id}/approve`).expect(404);
      expect(await applicant.roles()).toEqual([]);
    });

    it('rejects an unknown school code (404) and an existing teacher (409)', async () => {
      const platform = await login(PLATFORM_ADMIN);
      const applicant = await login('applicant@school.test');
      await applicant.post('/access-requests', { schoolCode: 'no-such-school' }).expect(404);
      const teacher = await joinViaInvitation(
        platform,
        schoolA.id,
        'teacher@school.test',
        'TEACHER',
      );
      await teacher.post('/access-requests', { schoolCode: schoolA.code }).expect(409);
    });
  });

  describe('profile and access summary', () => {
    it('USER-01: a valid profile is saved', async () => {
      const platform = await login(PLATFORM_ADMIN);
      const teacher = await joinViaInvitation(
        platform,
        schoolA.id,
        'teacher@school.test',
        'TEACHER',
      );

      const res = await teacher
        .patch('/me/profile', {
          name: '  Asha Rao ',
          teacherProfile: {
            schoolId: schoolA.id,
            title: 'Head of Mathematics',
            bio: 'Teaches algebra.',
          },
        })
        .expect(200);
      const { profile } = res.body as ProfileResponse;
      expect(profile.name).toBe('Asha Rao');
      expect(profile.teacherProfiles).toEqual([
        {
          schoolId: schoolA.id,
          schoolName: 'School A',
          title: 'Head of Mathematics',
          bio: 'Teaches algebra.',
        },
      ]);
      // Persisted, and reflected in the session user.
      expect(((await teacher.get('/me/profile')).body as ProfileResponse).profile.name).toBe(
        'Asha Rao',
      );
      expect(meResponseSchema.parse((await teacher.get('/auth/me')).body).user.name).toBe(
        'Asha Rao',
      );
    });

    it('rejects an invalid profile (400) and another school’s teacher profile (404)', async () => {
      const platform = await login(PLATFORM_ADMIN);
      const teacher = await joinViaInvitation(
        platform,
        schoolA.id,
        'teacher@school.test',
        'TEACHER',
      );
      await teacher.patch('/me/profile', { name: '   ' }).expect(400);
      await teacher.patch('/me/profile', {}).expect(400);
      await teacher
        .patch('/me/profile', { teacherProfile: { schoolId: schoolB.id, title: 'X' } })
        .expect(404);
    });

    it('summarises memberships with school names and effective permissions', async () => {
      const platform = await login(PLATFORM_ADMIN);
      const teacher = await joinViaInvitation(
        platform,
        schoolA.id,
        'teacher@school.test',
        'TEACHER',
      );
      const { memberships } = (await teacher.get('/me/access').expect(200))
        .body as MyAccessResponse;
      expect(memberships).toHaveLength(1);
      expect(memberships[0]).toMatchObject({
        schoolId: schoolA.id,
        schoolName: 'School A',
        roles: ['TEACHER'],
      });
      expect(memberships[0]!.permissions).toContain('class.create');
      expect(memberships[0]!.permissions).not.toContain('audit.view');

      const admin = (await platform.get('/me/access').expect(200)).body as MyAccessResponse;
      expect(admin.memberships[0]).toMatchObject({
        schoolId: null,
        schoolName: null,
        roles: ['ADMIN'],
      });
    });

    it('requires a session (401)', async () => {
      await request(app.getHttpServer()).get('/api/me/profile').expect(401);
      await request(app.getHttpServer()).get('/api/me/invitations').expect(401);
    });
  });
});
