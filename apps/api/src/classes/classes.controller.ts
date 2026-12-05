import type {
  ClassEnrollmentsResponse,
  ClassesResponse,
  ClassResponse,
  CreateClassRequest,
  EnrollmentStatus,
  JoinClassRequest,
  JoinClassResponse,
  MyEnrollmentsResponse,
  SubjectRequest,
  SubjectSummary,
  UpdateClassRequest,
} from '@dhiyora/types';
import {
  createClassSchema,
  enrollmentStatusSchema,
  joinClassSchema,
  subjectSchema,
  updateClassSchema,
} from '@dhiyora/validation';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { AccountRateLimit } from '../common/rate-limits.js';
import type { Request } from 'express';
import { RequirePermission } from '../access/require-permission.decorator.js';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth } from '../auth/decorators.js';
import { requestContext } from '../auth/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { ClassesService } from './classes.service.js';
import { type EnrollmentDecision, EnrollmentsService } from './enrollments.service.js';

/** Class-code attempts allowed per client IP per minute (limits guessing codes). */
export const JOIN_RATE_LIMIT = { limit: 10, ttl: 60_000 };

/**
 * Per-class routes. The class's school is not in the URL, so ClassAccessService checks the
 * viewer's roles against the class's own school on every request (CLS-05).
 */
@Controller('classes/:classId')
export class ClassController {
  constructor(
    private readonly classes: ClassesService,
    private readonly enrollments: EnrollmentsService,
  ) {}

  @Get()
  async get(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
  ): Promise<ClassResponse> {
    return { class: await this.classes.detail(auth.user, classId) };
  }

  @Patch()
  async update(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Body(new ZodValidationPipe(updateClassSchema)) body: UpdateClassRequest,
    @Req() req: Request,
  ): Promise<ClassResponse> {
    return { class: await this.classes.update(auth.user, classId, body, requestContext(req)) };
  }

  @Post('archive')
  @HttpCode(HttpStatus.OK)
  async archive(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Req() req: Request,
  ): Promise<ClassResponse> {
    return {
      class: await this.classes.setArchived(auth.user, classId, true, requestContext(req)),
    };
  }

  @Post('restore')
  @HttpCode(HttpStatus.OK)
  async restore(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Req() req: Request,
  ): Promise<ClassResponse> {
    return {
      class: await this.classes.setArchived(auth.user, classId, false, requestContext(req)),
    };
  }

  @Post('code/rotate')
  @HttpCode(HttpStatus.OK)
  async rotateCode(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Req() req: Request,
  ): Promise<ClassResponse> {
    return { class: await this.classes.rotateCode(auth.user, classId, requestContext(req)) };
  }

  // ── Subjects ───────────────────────────────────────────────────────

  @Post('subjects')
  addSubject(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Body(new ZodValidationPipe(subjectSchema)) body: SubjectRequest,
    @Req() req: Request,
  ): Promise<SubjectSummary> {
    return this.classes.addSubject(auth.user, classId, body.name, requestContext(req));
  }

  @Patch('subjects/:subjectId')
  renameSubject(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('subjectId') subjectId: string,
    @Body(new ZodValidationPipe(subjectSchema)) body: SubjectRequest,
    @Req() req: Request,
  ): Promise<SubjectSummary> {
    return this.classes.renameSubject(
      auth.user,
      classId,
      subjectId,
      body.name,
      requestContext(req),
    );
  }

  @Delete('subjects/:subjectId')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeSubject(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('subjectId') subjectId: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.classes.removeSubject(auth.user, classId, subjectId, requestContext(req));
  }

  // ── Enrollments ────────────────────────────────────────────────────

  @Get('enrollments')
  async enrollmentsList(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Query('status', new ZodValidationPipe(enrollmentStatusSchema.optional()))
    status?: EnrollmentStatus,
  ): Promise<ClassEnrollmentsResponse> {
    return { enrollments: await this.enrollments.listForClass(auth.user, classId, status) };
  }

  @Post('enrollments/:enrollmentId/approve')
  @HttpCode(HttpStatus.NO_CONTENT)
  approve(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('enrollmentId') enrollmentId: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.decide(auth, classId, enrollmentId, 'approve', req);
  }

  @Post('enrollments/:enrollmentId/reject')
  @HttpCode(HttpStatus.NO_CONTENT)
  reject(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('enrollmentId') enrollmentId: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.decide(auth, classId, enrollmentId, 'reject', req);
  }

  @Post('enrollments/:enrollmentId/remove')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('enrollmentId') enrollmentId: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.decide(auth, classId, enrollmentId, 'remove', req);
  }

  private decide(
    auth: AuthContext,
    classId: string,
    enrollmentId: string,
    decision: EnrollmentDecision,
    req: Request,
  ): Promise<void> {
    return this.enrollments.decide(auth.user, classId, enrollmentId, decision, requestContext(req));
  }
}

/** A teacher creates classes; school administrators list a school's classes. */
@Controller('schools/:schoolId/classes')
export class SchoolClassesController {
  constructor(private readonly classes: ClassesService) {}

  @Post()
  @RequirePermission('class.create', { schoolParam: 'schoolId' })
  async create(
    @CurrentAuth() auth: AuthContext,
    @Param('schoolId') schoolId: string,
    @Body(new ZodValidationPipe(createClassSchema)) body: CreateClassRequest,
    @Req() req: Request,
  ): Promise<ClassResponse> {
    return { class: await this.classes.create(auth.user, schoolId, body, requestContext(req)) };
  }

  @Get()
  @RequirePermission('class.manage', { schoolParam: 'schoolId' })
  async list(@Param('schoolId') schoolId: string): Promise<ClassesResponse> {
    return { classes: await this.classes.listForSchool(schoolId) };
  }
}

/** The signed-in user's own classes: teaching and enrolled. */
@Controller('me')
export class MyClassesController {
  constructor(
    private readonly classes: ClassesService,
    private readonly enrollments: EnrollmentsService,
  ) {}

  @Get('teaching-classes')
  async teaching(@CurrentAuth() auth: AuthContext): Promise<ClassesResponse> {
    return { classes: await this.classes.listTeaching(auth.user) };
  }

  @Get('enrollments')
  async mine(@CurrentAuth() auth: AuthContext): Promise<MyEnrollmentsResponse> {
    return { enrollments: await this.enrollments.listMine(auth.user) };
  }
}

/**
 * CLS-03: any signed-in user may enter a class code (owner decision S6-2: someone new to the school
 * only creates a request). Rate limited to make guessing codes impractical.
 */
@Controller('enrollments')
export class JoinController {
  constructor(private readonly enrollments: EnrollmentsService) {}

  @Post('join')
  @AccountRateLimit(JOIN_RATE_LIMIT)
  async join(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(joinClassSchema)) body: JoinClassRequest,
    @Req() req: Request,
  ): Promise<JoinClassResponse> {
    return { enrollment: await this.enrollments.join(auth.user, body.code, requestContext(req)) };
  }
}
