import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  ClassDetail,
  ClassMaterialsResponse,
  ClassResponse,
  MaterialResponse,
  MaterialsResponse,
  MaterialSummary,
  MyInvitationsResponse,
} from '@dhiyora/types';
import { MATERIAL_MAX_DOCUMENT_BYTES } from '@dhiyora/validation';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { seedDatabase } from '../../src/database/seed.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { UPLOAD_TEMP_DIR } from '../../src/materials/materials.controller.js';
import { createTestApp } from '../app.js';
import { type Client, signIn } from '../clients.js';
import { createTestPrisma, resetDatabase } from '../db.js';
import { createSchool } from '../factories.js';
import { sampleFiles } from '../files.js';

const PLATFORM_ADMIN = 'platform.admin@school.test';
const PDF = 'application/pdf';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

describe('Study materials — Sprint 7 (integration, real PostgreSQL, local storage driver)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaClient;
  let schoolA: { id: string };
  let schoolB: { id: string };
  let platform: Client;
  let teacher: Client;
  let student: Client;
  let klass: ClassDetail;

  beforeAll(async () => {
    prisma = createTestPrisma();
    ({ app } = await createTestApp());
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    await seedDatabase(prisma, { adminEmail: PLATFORM_ADMIN });
    schoolA = await createSchool(prisma, 'School A');
    schoolB = await createSchool(prisma, 'School B');
    platform = await signIn(app, PLATFORM_ADMIN);
    teacher = await member(schoolA.id, 'teacher@school.test', 'TEACHER');
    klass = await createClass(teacher, schoolA.id);
    student = await enrolledStudent(klass, 'student@school.test');
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  // ── Helpers ──────────────────────────────────────────────────────────

  async function member(schoolId: string, email: string, role: 'ADMIN' | 'TEACHER') {
    await platform.post(`/schools/${schoolId}/invitations`, { email, role }).expect(201);
    const user = await signIn(app, email);
    const { invitations } = (await user.get('/me/invitations').expect(200))
      .body as MyInvitationsResponse;
    await user.post(`/me/invitations/${invitations[0]!.id}/accept`).expect(204);
    return user;
  }

  async function createClass(owner: Client, schoolId: string, name = 'Physics 9B') {
    return (
      (
        await owner
          .post(`/schools/${schoolId}/classes`, { name, joinRequiresApproval: false })
          .expect(201)
      ).body as ClassResponse
    ).class;
  }

  /** A student of the class's school who joins with the code (approval is off for the class). */
  async function enrolledStudent(target: ClassDetail, email: string) {
    const user = await prisma.user.create({ data: { email, name: email.split('@')[0]! } });
    const role = await prisma.role.findUniqueOrThrow({ where: { name: 'STUDENT' } });
    await prisma.userRole.create({
      data: { userId: user.id, roleId: role.id, schoolId: target.school.id },
    });
    await prisma.studentProfile.create({ data: { userId: user.id, schoolId: target.school.id } });
    const client = await signIn(app, email);
    await client.post('/enrollments/join', { code: target.manage!.classCode }).expect(201);
    return client;
  }

  async function upload(
    owner: Client,
    fields: Record<string, string> = {},
    file: { content: Buffer; name: string; contentType?: string } = {
      content: sampleFiles.pdf(),
      name: 'Chapter 1.pdf',
      contentType: PDF,
    },
    classId = klass.id,
    expected = 201,
  ) {
    const res = await owner
      .upload(`/classes/${classId}/materials`, { title: 'Chapter 1 notes', ...fields }, file)
      .expect(expected);
    return res.body as MaterialResponse & { message?: string };
  }

  async function list(user: Client, classId = klass.id, expected = 200) {
    const res = await user.get(`/classes/${classId}/materials`).expect(expected);
    return ((res.body as MaterialsResponse).materials ?? []).map((m) => m.title);
  }

  /** Follows a view/download redirect to the signed link and fetches the file without a session. */
  async function fetchThroughLink(user: Client, material: MaterialSummary, mode: string) {
    const redirect = await user.get(`/classes/${klass.id}/materials/${material.id}/${mode}`);
    expect(redirect.status).toBe(302);
    expect(redirect.headers['cache-control']).toBe('no-store');
    const location = redirect.headers.location!;
    expect(location).toMatch(/^\/api\/files\/local\//);
    return user.anonymous(location).buffer(true);
  }

  async function storedPath(materialId: string) {
    const row = await prisma.file.findUniqueOrThrow({ where: { id: materialId } });
    return join(process.env.LOCAL_STORAGE_DIR!, row.storageKey);
  }

  async function auditActions(): Promise<string[]> {
    return (await prisma.auditLog.findMany({ orderBy: { createdAt: 'asc' } })).map((l) => l.action);
  }

  // ── MAT-01 ───────────────────────────────────────────────────────────

  describe('MAT-01: upload material', () => {
    it('stores a valid file under a random name and saves its metadata', async () => {
      const tempBefore = (await readdir(UPLOAD_TEMP_DIR)).length;
      const { material } = await upload(teacher, { description: 'Read before Monday' });
      expect(material).toMatchObject({
        classId: klass.id,
        title: 'Chapter 1 notes',
        description: 'Read before Monday',
        fileName: 'Chapter 1.pdf',
        mimeType: PDF,
        kind: 'pdf',
        sizeBytes: sampleFiles.pdf().length,
        published: true,
        downloadable: true,
        subject: null,
        uploadedBy: { name: 'teacher' },
      });

      const row = await prisma.file.findUniqueOrThrow({ where: { id: material.id } });
      expect(row).toMatchObject({
        schoolId: schoolA.id,
        classId: klass.id,
        purpose: 'STUDY_MATERIAL',
        visibility: 'CLASS',
      });
      // The storage name is random and never contains the uploaded name.
      expect(row.storageKey).toMatch(
        new RegExp(`^schools/${schoolA.id}/classes/${klass.id}/materials/[0-9a-f-]{36}$`),
      );
      expect((await stat(await storedPath(material.id))).size).toBe(sampleFiles.pdf().length);
      // The temporary upload is removed.
      expect((await readdir(UPLOAD_TEMP_DIR)).length).toBe(tempBefore);
      expect(await auditActions()).toContain('material.upload');
    });

    it('accepts every allowed type, including a type the browser did not declare', async () => {
      const files = [
        { content: sampleFiles.png(), name: 'diagram.png', contentType: 'image/png' },
        { content: sampleFiles.jpeg(), name: 'photo.JPG', contentType: 'image/jpeg' },
        { content: sampleFiles.docx(), name: 'worksheet.docx' }, // octet-stream
        { content: sampleFiles.pptx(), name: 'slides.pptx' },
        { content: sampleFiles.xlsx(), name: 'marks.xlsx' },
        { content: sampleFiles.mp4(), name: 'lesson.mp4', contentType: 'video/mp4' },
        { content: sampleFiles.webm(), name: 'lesson.webm', contentType: 'video/webm' },
      ];
      for (const file of files) await upload(teacher, { title: file.name }, file);
      expect(await list(teacher)).toHaveLength(files.length);
    });

    it('saves a draft with a subject and download turned off', async () => {
      const subject = (
        await teacher.post(`/classes/${klass.id}/subjects`, { name: 'Optics' }).expect(201)
      ).body as { id: string };
      const { material } = await upload(teacher, {
        subjectId: subject.id,
        published: 'false',
        downloadable: 'false',
      });
      expect(material).toMatchObject({
        published: false,
        downloadable: false,
        subject: { id: subject.id, name: 'Optics' },
      });
    });

    it('rejects files whose content does not match their name, and disallowed types', async () => {
      const tempBefore = (await readdir(UPLOAD_TEMP_DIR)).length;
      const cases = [
        // A program renamed to .pdf.
        { file: { content: sampleFiles.exe(), name: 'notes.pdf', contentType: PDF }, status: 415 },
        // PDF content declared as an image by the browser.
        {
          file: { content: sampleFiles.pdf(), name: 'notes.pdf', contentType: 'image/png' },
          status: 415,
        },
        // A PDF renamed to .png.
        { file: { content: sampleFiles.pdf(), name: 'notes.png' }, status: 415 },
        { file: { content: sampleFiles.svg(), name: 'logo.svg' }, status: 415 },
        { file: { content: sampleFiles.html(), name: 'page.html' }, status: 415 },
        { file: { content: sampleFiles.docm(), name: 'macro.docx' }, status: 415 },
        { file: { content: Buffer.from('MZ'), name: 'setup.exe' }, status: 415 },
        { file: { content: Buffer.alloc(0), name: 'empty.pdf' }, status: 400 },
      ];
      for (const { file, status } of cases) {
        await upload(teacher, {}, file, klass.id, status);
      }
      expect(await prisma.file.count()).toBe(0);
      expect((await readdir(UPLOAD_TEMP_DIR)).length).toBe(tempBefore);
    });

    it('enforces the size limit per type (25 MB for documents)', async () => {
      const big = Buffer.concat([sampleFiles.pdf(), Buffer.alloc(MATERIAL_MAX_DOCUMENT_BYTES)]);
      const body = await upload(
        teacher,
        {},
        { content: big, name: 'huge.pdf', contentType: PDF },
        klass.id,
        413,
      );
      expect(body.message).toMatch(/25 MB/);
      expect(await prisma.file.count()).toBe(0);
    });

    it('validates the form: file, title, subject and view-only Office files', async () => {
      await teacher.upload(`/classes/${klass.id}/materials`, { title: 'No file' }).expect(400);
      await upload(teacher, { title: '' }, undefined, klass.id, 400);
      // A subject of another class.
      const other = await createClass(teacher, schoolA.id, 'Chemistry 9B');
      const foreign = (
        await teacher.post(`/classes/${other.id}/subjects`, { name: 'Acids' }).expect(201)
      ).body as { id: string };
      await upload(teacher, { subjectId: foreign.id }, undefined, klass.id, 400);
      // Word files cannot be shown in a browser, so they cannot be view-only.
      const body = await upload(
        teacher,
        { downloadable: 'false' },
        { content: sampleFiles.docx(), name: 'worksheet.docx', contentType: DOCX },
        klass.id,
        400,
      );
      expect(body.message).toMatch(/view-only/);
    });

    it('only the class’s own teacher can upload (others get 404)', async () => {
      const colleague = await member(schoolA.id, 'colleague@school.test', 'TEACHER');
      const outsider = await member(schoolB.id, 'outsider@school.test', 'TEACHER');
      const schoolAdmin = await member(schoolA.id, 'head@school.test', 'ADMIN');
      for (const user of [colleague, outsider, schoolAdmin, student]) {
        await upload(user, {}, undefined, klass.id, 404);
      }
      await upload(teacher, {}, undefined, 'no-such-class', 404);
      expect(await prisma.file.count()).toBe(0);
    });

    it('requires a session and the CSRF token', async () => {
      await teacher.anonymous(`/api/classes/${klass.id}/materials`).expect(401);
      const { status } = await (
        await import('supertest')
      )
        .default(app.getHttpServer())
        .post(`/api/classes/${klass.id}/materials`)
        .field('title', 'x');
      expect(status).toBe(403);
    });
  });

  // ── Students: viewing and downloading ────────────────────────────────

  describe('students view and download published materials', () => {
    it('lists published materials only and serves them through short-lived links', async () => {
      const { material } = await upload(teacher);
      await upload(teacher, { title: 'Draft answers', published: 'false' });
      expect(await list(student)).toEqual(['Chapter 1 notes']);
      expect(await list(teacher)).toEqual(['Draft answers', 'Chapter 1 notes']);

      const viewed = await fetchThroughLink(student, material, 'view');
      expect(viewed.status).toBe(200);
      expect(viewed.headers['content-type']).toBe(PDF);
      expect(viewed.headers['content-disposition']).toMatch(/^inline; filename="Chapter 1.pdf"/);
      expect(viewed.headers['x-content-type-options']).toBe('nosniff');
      expect(viewed.body).toEqual(sampleFiles.pdf());

      const downloaded = await fetchThroughLink(student, material, 'download');
      expect(downloaded.headers['content-disposition']).toMatch(/^attachment;/);
    });

    it('a view-only material can be viewed but not downloaded by students', async () => {
      const { material } = await upload(teacher, { downloadable: 'false' });
      expect((await fetchThroughLink(student, material, 'view')).status).toBe(200);
      const res = await student
        .get(`/classes/${klass.id}/materials/${material.id}/download`)
        .expect(403);
      expect((res.body as { message: string }).message).toMatch(/not allowed downloading/);
      // The teacher can always download.
      expect((await fetchThroughLink(teacher, material, 'download')).status).toBe(200);
    });

    it('Office files open as a download', async () => {
      const { material } = await upload(
        teacher,
        {},
        { content: sampleFiles.docx(), name: 'worksheet.docx' },
      );
      const res = await fetchThroughLink(student, material, 'view');
      expect(res.headers['content-type']).toBe(DOCX);
      expect(res.headers['content-disposition']).toMatch(/^attachment;/);
    });

    it('lists materials across classes on the Study materials pages', async () => {
      await upload(teacher);
      const second = await createClass(teacher, schoolA.id, 'Chemistry 9B');
      await upload(teacher, { title: 'Periodic table' }, undefined, second.id);
      await upload(teacher, { title: 'Hidden', published: 'false' }, undefined, second.id);

      const mine = (await student.get('/me/materials').expect(200)).body as ClassMaterialsResponse;
      expect(mine.materials.map((m) => [m.title, m.class.name])).toEqual([
        ['Chapter 1 notes', 'Physics 9B'],
      ]);
      const teaching = (await teacher.get('/me/teaching-materials').expect(200))
        .body as ClassMaterialsResponse;
      expect(teaching.materials.map((m) => m.title)).toEqual([
        'Hidden',
        'Periodic table',
        'Chapter 1 notes',
      ]);
    });
  });

  // ── MAT-02 and tenant isolation ──────────────────────────────────────

  describe('MAT-02: unauthorized users cannot reach private files', () => {
    it('students outside the class, other schools and drafts get 404', async () => {
      const { material } = await upload(teacher);
      const { material: draft } = await upload(teacher, { title: 'Draft', published: 'false' });

      // A student of the same school who is not in this class.
      const otherClass = await createClass(teacher, schoolA.id, 'Biology 9B');
      const classmate = await enrolledStudent(otherClass, 'classmate@school.test');
      // A teacher of another school (CLS-05).
      const outsider = await member(schoolB.id, 'outsider@school.test', 'TEACHER');

      for (const user of [classmate, outsider]) {
        await list(user, klass.id, 404);
        await user.get(`/classes/${klass.id}/materials/${material.id}/view`).expect(404);
        await user.get(`/classes/${klass.id}/materials/${material.id}/download`).expect(404);
        const mine = (await user.get('/me/materials').expect(200)).body as ClassMaterialsResponse;
        expect(mine.materials).toEqual([]);
      }
      // An enrolled student cannot open a draft.
      await student.get(`/classes/${klass.id}/materials/${draft.id}/view`).expect(404);
      // A material cannot be reached through another class's URL.
      await teacher.get(`/classes/${otherClass.id}/materials/${material.id}/view`).expect(404);
    });

    it('a removed student loses access at once; a pending request gives none', async () => {
      const { material } = await upload(teacher);
      expect(await list(student)).toHaveLength(1);
      const [enrollment] = (
        (await teacher.get(`/classes/${klass.id}/enrollments?status=ACTIVE`).expect(200)).body as {
          enrollments: { id: string }[];
        }
      ).enrollments;
      await teacher.post(`/classes/${klass.id}/enrollments/${enrollment!.id}/remove`).expect(204);
      await list(student, klass.id, 404);
      await student.get(`/classes/${klass.id}/materials/${material.id}/view`).expect(404);
      expect(
        ((await student.get('/me/materials').expect(200)).body as ClassMaterialsResponse).materials,
      ).toEqual([]);
    });

    it('signed links are required, cannot be altered and expire', async () => {
      const { material } = await upload(teacher);
      const redirect = await student
        .get(`/classes/${klass.id}/materials/${material.id}/view`)
        .expect(302);
      const location = redirect.headers.location!;
      await student.anonymous(location).expect(200);
      await student.anonymous(`${location}x`).expect(404);
      await student.anonymous('/api/files/local/not-a-token').expect(404);

      const realNow = Date.now;
      try {
        Date.now = () => realNow() + 6 * 60 * 1000;
        await student.anonymous(location).expect(404);
      } finally {
        Date.now = realNow;
      }
    });

    it('the school administrator can see (read-only) but not change materials', async () => {
      const { material } = await upload(teacher, { published: 'false' });
      const schoolAdmin = await member(schoolA.id, 'head@school.test', 'ADMIN');
      expect(await list(schoolAdmin)).toEqual(['Chapter 1 notes']);
      await schoolAdmin
        .patch(`/classes/${klass.id}/materials/${material.id}`, { published: true })
        .expect(404);
      await schoolAdmin.delete(`/classes/${klass.id}/materials/${material.id}`).expect(404);
      await student
        .patch(`/classes/${klass.id}/materials/${material.id}`, { published: true })
        .expect(404);
    });
  });

  // ── Teacher changes ──────────────────────────────────────────────────

  describe('editing, publishing and deleting', () => {
    it('edits details and records publish/unpublish in the audit log', async () => {
      const { material } = await upload(teacher, { published: 'false' });
      const subject = (
        await teacher.post(`/classes/${klass.id}/subjects`, { name: 'Optics' }).expect(201)
      ).body as { id: string };

      const published = (
        await teacher
          .patch(`/classes/${klass.id}/materials/${material.id}`, { published: true })
          .expect(200)
      ).body as MaterialResponse;
      expect(published.material.published).toBe(true);
      expect(await list(student)).toEqual(['Chapter 1 notes']);

      await teacher
        .patch(`/classes/${klass.id}/materials/${material.id}`, {
          title: 'Chapter 1 — light',
          subjectId: subject.id,
          downloadable: false,
        })
        .expect(200);
      await teacher
        .patch(`/classes/${klass.id}/materials/${material.id}`, { published: false })
        .expect(200);
      expect(await list(student)).toEqual([]);
      await teacher.patch(`/classes/${klass.id}/materials/${material.id}`, {}).expect(400);

      expect(await auditActions()).toEqual(
        expect.arrayContaining(['material.publish', 'material.update', 'material.unpublish']),
      );
      const update = await prisma.auditLog.findFirstOrThrow({
        where: { action: 'material.update' },
      });
      expect(update.before).toEqual({
        title: 'Chapter 1 notes',
        subjectId: null,
        downloadable: true,
      });

      // Removing the subject keeps the material, without the subject.
      await teacher.delete(`/classes/${klass.id}/subjects/${subject.id}`).expect(204);
      const [after] = (
        (await teacher.get(`/classes/${klass.id}/materials`).expect(200)).body as MaterialsResponse
      ).materials;
      expect(after!.subject).toBeNull();
    });

    it('deleting removes the stored file and keeps the record for the audit history (S7-6)', async () => {
      const { material } = await upload(teacher);
      const path = await storedPath(material.id);
      await teacher.delete(`/classes/${klass.id}/materials/${material.id}`).expect(204);

      await expect(stat(path)).rejects.toThrow();
      const row = await prisma.file.findUniqueOrThrow({ where: { id: material.id } });
      expect(row.deletedAt).not.toBeNull();
      expect(await list(teacher)).toEqual([]);
      await student.get(`/classes/${klass.id}/materials/${material.id}/view`).expect(404);
      await teacher.delete(`/classes/${klass.id}/materials/${material.id}`).expect(404);
      expect(await auditActions()).toContain('material.delete');
    });

    it('an archived class is read-only, but students can still open its materials', async () => {
      const { material } = await upload(teacher);
      await teacher.post(`/classes/${klass.id}/archive`).expect(200);
      await upload(teacher, {}, undefined, klass.id, 409);
      await teacher
        .patch(`/classes/${klass.id}/materials/${material.id}`, { title: 'New' })
        .expect(409);
      await teacher.delete(`/classes/${klass.id}/materials/${material.id}`).expect(409);
      expect((await fetchThroughLink(student, material, 'view')).status).toBe(200);
    });
  });
});
