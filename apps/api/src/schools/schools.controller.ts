import type {
  CreateSchoolRequest,
  SchoolSummary,
  SchoolsResponse,
  SchoolTeachersResponse,
} from '@dhiyora/types';
import { createSchoolSchema } from '@dhiyora/validation';
import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermission } from '../access/require-permission.decorator.js';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth } from '../auth/decorators.js';
import { requestContext } from '../auth/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { SchoolsService } from './schools.service.js';

@Controller('schools')
export class SchoolsController {
  constructor(private readonly schools: SchoolsService) {}

  /** SCH-01 — platform administrator only (checked in the service: no school is in scope yet). */
  @Post()
  @RequirePermission('school.manage')
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(createSchoolSchema)) body: CreateSchoolRequest,
    @Req() req: Request,
  ): Promise<SchoolSummary> {
    return this.schools.create(auth.user, body, requestContext(req));
  }

  /** The schools the user administers (all schools for the platform administrator). */
  @Get()
  @RequirePermission('school.manage')
  async list(@CurrentAuth() auth: AuthContext): Promise<SchoolsResponse> {
    return { schools: await this.schools.listForAdmin(auth.user) };
  }

  @Get(':schoolId/teachers')
  @RequirePermission('teacher.manage', { schoolParam: 'schoolId' })
  async teachers(@Param('schoolId') schoolId: string): Promise<SchoolTeachersResponse> {
    return { teachers: await this.schools.listTeachers(schoolId) };
  }
}
