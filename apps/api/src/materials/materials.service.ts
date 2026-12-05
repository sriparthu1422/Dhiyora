import { randomUUID } from 'node:crypto';
import type {
  AuthUser,
  ClassMaterial,
  MaterialSummary,
  UpdateMaterialRequest,
  UploadMaterialFields,
} from '@dhiyora/types';
import {
  type MaterialFileType,
  materialTypeForMime,
  materialTypeForName,
} from '@dhiyora/validation';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { can, hasSchoolRole } from '../access/permissions.js';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import { ClassAccessService, type ClassWithRelations } from '../classes/class-access.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { detectFileType } from '../storage/file-signature.js';
import {
  type FileDisposition,
  FILE_LINK_TTL_SECONDS,
  FileStorage,
  safeFileName,
} from '../storage/file-storage.js';

/** The parts of an uploaded file (written to a temporary folder by the upload interceptor). */
export interface UploadedFileInfo {
  path: string;
  originalname: string;
  mimetype: string;
  size: number;
}

const MATERIAL_INCLUDE = {
  subject: { select: { id: true, name: true } },
  owner: { select: { name: true } },
  class: { select: { id: true, name: true } },
} satisfies Prisma.FileInclude;

type MaterialRow = Prisma.FileGetPayload<{ include: typeof MATERIAL_INCLUDE }>;

/** Content types a browser may report when it does not know a file's type. */
const UNDECLARED_TYPES = new Set(['', 'application/octet-stream']);

const VIEW_ONLY_NOT_POSSIBLE =
  'Word, PowerPoint and Excel files cannot be opened in the browser, so students must be allowed to download them. Upload a PDF to share it view-only.';

const NOT_FOUND = 'Material not found';

/**
 * Study materials (Phase 1.7). Teachers upload files to their classes; enrolled students view and,
 * where allowed, download published ones. Every file is private in storage and reached only through
 * a short-lived signed link issued after the access check here (MAT-01, MAT-02, CLS-05).
 */
@Injectable()
export class MaterialsService {
  private readonly logger = new Logger(MaterialsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ClassAccessService,
    private readonly storage: FileStorage,
    private readonly audit: AuditService,
  ) {}

  /** MAT-01: the class's teacher uploads a file; it is checked, stored and recorded. */
  async upload(
    actor: AuthUser,
    classId: string,
    fields: UploadMaterialFields,
    file: UploadedFileInfo | undefined,
    context: RequestContext,
  ): Promise<MaterialSummary> {
    if (!file) throw new BadRequestException('Choose a file to upload');
    const klass = await this.access.requireTeacher(actor, classId, 'material.manage');
    const subjectId = this.checkSubject(klass, fields.subjectId);
    const fileName = safeFileName(file.originalname);
    const type = await this.checkFile(file, fileName);
    const downloadable = fields.downloadable ?? true;
    if (!downloadable && !type.viewable) throw new BadRequestException(VIEW_ONLY_NOT_POSSIBLE);

    const storageKey = `schools/${klass.schoolId}/classes/${klass.id}/materials/${randomUUID()}`;
    await this.storage.save(storageKey, file.path, type.mimeType);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const created = await tx.file.create({
          data: {
            schoolId: klass.schoolId,
            ownerId: actor.id,
            classId: klass.id,
            purpose: 'STUDY_MATERIAL',
            visibility: (fields.published ?? true) ? 'CLASS' : 'PRIVATE',
            storageKey,
            originalName: fileName,
            mimeType: type.mimeType,
            sizeBytes: file.size,
            title: fields.title,
            description: fields.description ?? null,
            subjectId,
            downloadable,
          },
          include: MATERIAL_INCLUDE,
        });
        await this.audit.record(
          {
            actorId: actor.id,
            schoolId: klass.schoolId,
            action: 'material.upload',
            entityType: 'File',
            entityId: created.id,
            after: {
              classId: klass.id,
              title: created.title,
              fileName,
              mimeType: type.mimeType,
              sizeBytes: file.size,
              published: created.visibility === 'CLASS',
              downloadable,
            },
            context,
          },
          tx,
        );
        return created;
      });
      return toSummary(row);
    } catch (error) {
      // Do not leave an unrecorded object behind.
      await this.storage.delete(storageKey).catch(() => undefined);
      throw error;
    }
  }

  /** Teachers and school administrators see every material; students see published ones. */
  async listForClass(actor: AuthUser, classId: string): Promise<MaterialSummary[]> {
    const { klass, viewerRole } = await this.access.requireViewer(actor, classId);
    if (viewerRole === 'student' && !can(actor, 'material.view', klass.schoolId)) {
      throw new NotFoundException('Class not found');
    }
    const rows = await this.prisma.file.findMany({
      where: {
        classId: klass.id,
        purpose: 'STUDY_MATERIAL',
        deletedAt: null,
        ...(viewerRole === 'student' ? { visibility: 'CLASS' as const } : {}),
      },
      include: MATERIAL_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toSummary);
  }

  async update(
    actor: AuthUser,
    classId: string,
    materialId: string,
    input: UpdateMaterialRequest,
    context: RequestContext,
  ): Promise<MaterialSummary> {
    const klass = await this.access.requireTeacher(actor, classId, 'material.manage');
    const current = await this.findMaterial(klass.id, materialId);
    const subjectId =
      input.subjectId === undefined ? undefined : this.checkSubject(klass, input.subjectId);
    const downloadable = input.downloadable ?? current.downloadable;
    if (!downloadable && !materialTypeForMime(current.mimeType)?.viewable) {
      throw new BadRequestException(VIEW_ONLY_NOT_POSSIBLE);
    }
    const visibility =
      input.published === undefined ? undefined : input.published ? 'CLASS' : 'PRIVATE';

    const before = snapshot(current);
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.file.update({
        where: { id: current.id },
        data: {
          title: input.title,
          description: input.description,
          subjectId,
          downloadable: input.downloadable,
          visibility,
        },
        include: MATERIAL_INCLUDE,
      });
      const after = snapshot(updated);
      const changed = (Object.keys(after) as (keyof typeof after)[]).filter(
        (key) => after[key] !== before[key],
      );
      if (changed.length > 0) {
        const onlyPublishing = changed.length === 1 && changed[0] === 'published';
        await this.audit.record(
          {
            actorId: actor.id,
            schoolId: klass.schoolId,
            action: onlyPublishing
              ? after.published
                ? 'material.publish'
                : 'material.unpublish'
              : 'material.update',
            entityType: 'File',
            entityId: updated.id,
            before: pick(before, changed),
            after: pick(after, changed),
            context,
          },
          tx,
        );
      }
      return updated;
    });
    return toSummary(row);
  }

  /** S7-6: the record is kept (soft-deleted) for the audit history; the stored file is removed. */
  async remove(
    actor: AuthUser,
    classId: string,
    materialId: string,
    context: RequestContext,
  ): Promise<void> {
    const klass = await this.access.requireTeacher(actor, classId, 'material.manage');
    const current = await this.findMaterial(klass.id, materialId);
    await this.prisma.$transaction(async (tx) => {
      await tx.file.update({ where: { id: current.id }, data: { deletedAt: new Date() } });
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId: klass.schoolId,
          action: 'material.delete',
          entityType: 'File',
          entityId: current.id,
          before: { classId: klass.id, title: current.title, fileName: current.originalName },
          context,
        },
        tx,
      );
    });
    try {
      await this.storage.delete(current.storageKey);
    } catch (error) {
      // The record already says deleted and no link is issued for it any more.
      this.logger.error(
        `Could not remove stored object for material ${current.id}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /**
   * MAT-02: a short-lived link to the file, after checking that the user may see it. Students need
   * an active enrollment and a published material, and may download only when the teacher allows it.
   */
  async link(
    actor: AuthUser,
    classId: string,
    materialId: string,
    mode: 'view' | 'download',
  ): Promise<string> {
    const { klass, viewerRole } = await this.access.requireViewer(actor, classId);
    const material = await this.findMaterial(klass.id, materialId);
    const isStudent = viewerRole === 'student';
    if (
      isStudent &&
      (material.visibility !== 'CLASS' || !can(actor, 'material.view', klass.schoolId))
    ) {
      throw new NotFoundException(NOT_FOUND);
    }
    const type = materialTypeForMime(material.mimeType);
    const disposition: FileDisposition =
      mode === 'view' && type?.viewable ? 'inline' : 'attachment';
    if (disposition === 'attachment' && isStudent && !material.downloadable) {
      throw new ForbiddenException('Your teacher has not allowed downloading this material.');
    }
    return this.storage.signedUrl(material.storageKey, {
      disposition,
      fileName: material.originalName,
      contentType: material.mimeType,
      expiresInSeconds: FILE_LINK_TTL_SECONDS,
    });
  }

  /** Materials in every class the user teaches (the teacher's Study materials page). */
  async listTeaching(actor: AuthUser): Promise<ClassMaterial[]> {
    if (actor.status !== 'ACTIVE') return [];
    const rows = await this.prisma.file.findMany({
      where: {
        purpose: 'STUDY_MATERIAL',
        deletedAt: null,
        school: { status: 'ACTIVE' },
        class: { teacher: { userId: actor.id } },
      },
      include: MATERIAL_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    return rows.filter((row) => can(actor, 'material.manage', row.schoolId)).map(toClassMaterial);
  }

  /** Published materials in every class the student is actively enrolled in. */
  async listEnrolled(actor: AuthUser): Promise<ClassMaterial[]> {
    if (actor.status !== 'ACTIVE') return [];
    const rows = await this.prisma.file.findMany({
      where: {
        purpose: 'STUDY_MATERIAL',
        deletedAt: null,
        visibility: 'CLASS',
        school: { status: 'ACTIVE' },
        class: { enrollments: { some: { status: 'ACTIVE', student: { userId: actor.id } } } },
      },
      include: MATERIAL_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    return rows
      .filter(
        (row) =>
          can(actor, 'material.view', row.schoolId) &&
          hasSchoolRole(actor, 'STUDENT', row.schoolId),
      )
      .map(toClassMaterial);
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  private async findMaterial(classId: string, materialId: string) {
    const material = await this.prisma.file.findFirst({
      where: { id: materialId, classId, purpose: 'STUDY_MATERIAL', deletedAt: null },
      include: MATERIAL_INCLUDE,
    });
    if (!material) throw new NotFoundException(NOT_FOUND);
    return material;
  }

  /** A subject must belong to the same class. */
  private checkSubject(
    klass: ClassWithRelations,
    subjectId: string | null | undefined,
  ): string | null {
    if (!subjectId) return null;
    if (!klass.subjects.some((s) => s.id === subjectId)) {
      throw new BadRequestException('Choose one of this class’s subjects');
    }
    return subjectId;
  }

  /**
   * S7-3: the extension must be allowed, the browser's declared type (if any) must match it, and
   * the content must really be that type. The size limit depends on the type.
   */
  private async checkFile(file: UploadedFileInfo, fileName: string): Promise<MaterialFileType> {
    const type = materialTypeForName(fileName);
    if (!type) {
      throw new UnsupportedMediaTypeException(
        'This type of file cannot be uploaded. Use PDF, PNG, JPEG, WEBP, GIF, DOCX, PPTX, XLSX, MP4 or WEBM.',
      );
    }
    if (file.size === 0) throw new BadRequestException('This file is empty.');
    if (file.size > type.maxBytes) {
      throw new PayloadTooLargeException(
        `This file is too large. The limit is ${type.maxBytes / (1024 * 1024)} MB for ${type.kind === 'video' ? 'videos' : 'documents and images'}.`,
      );
    }
    const declared = file.mimetype.toLowerCase();
    const detected = await detectFileType(file.path);
    if (
      (!UNDECLARED_TYPES.has(declared) && declared !== type.mimeType) ||
      detected !== type.mimeType
    ) {
      throw new UnsupportedMediaTypeException(
        'The file’s content does not match its name. Check the file and try again.',
      );
    }
    return type;
  }
}

function snapshot(row: MaterialRow) {
  return {
    title: row.title,
    description: row.description,
    subjectId: row.subjectId,
    downloadable: row.downloadable,
    published: row.visibility === 'CLASS',
  };
}

function pick<T extends object>(value: T, keys: (keyof T)[]): Prisma.InputJsonValue {
  return Object.fromEntries(keys.map((key) => [key, value[key]])) as Prisma.InputJsonValue;
}

function toSummary(row: MaterialRow): MaterialSummary {
  return {
    id: row.id,
    classId: row.classId!,
    title: row.title ?? row.originalName,
    description: row.description,
    subject: row.subject,
    fileName: row.originalName,
    mimeType: row.mimeType,
    kind: materialTypeForMime(row.mimeType)?.kind ?? 'document',
    sizeBytes: row.sizeBytes,
    published: row.visibility === 'CLASS',
    downloadable: row.downloadable,
    uploadedBy: { name: row.owner.name },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toClassMaterial(row: MaterialRow): ClassMaterial {
  return { ...toSummary(row), class: { id: row.class!.id, name: row.class!.name } };
}
