import type {
  AccessRequestStatus,
  AccessRequestSummary,
  AccessRequestsResponse,
  CreateAccessRequestRequest,
} from '@dhiyora/types';
import { createAccessRequestSchema } from '@dhiyora/validation';
import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { RequirePermission } from '../access/require-permission.decorator.js';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth } from '../auth/decorators.js';
import { requestContext } from '../auth/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { AccessRequestsService } from './access-requests.service.js';

const statusQuery = z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional();

/** A signed-in user requests teacher access to a school and follows their requests. */
@Controller()
export class MyAccessRequestsController {
  constructor(private readonly requests: AccessRequestsService) {}

  @Post('access-requests')
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(createAccessRequestSchema)) body: CreateAccessRequestRequest,
    @Req() req: Request,
  ): Promise<AccessRequestSummary> {
    return this.requests.create(auth.user, body, requestContext(req));
  }

  @Get('me/access-requests')
  async listMine(@CurrentAuth() auth: AuthContext): Promise<AccessRequestsResponse> {
    return { requests: await this.requests.listMine(auth.user) };
  }
}

/** School administrators review teacher access requests for their school. */
@Controller('schools/:schoolId/access-requests')
export class SchoolAccessRequestsController {
  constructor(private readonly requests: AccessRequestsService) {}

  @Get()
  @RequirePermission('teacher.manage', { schoolParam: 'schoolId' })
  async list(
    @Param('schoolId') schoolId: string,
    @Query('status', new ZodValidationPipe(statusQuery)) status?: AccessRequestStatus,
  ): Promise<AccessRequestsResponse> {
    return { requests: await this.requests.listForSchool(schoolId, status) };
  }

  @Post(':id/approve')
  @RequirePermission('teacher.manage', { schoolParam: 'schoolId' })
  approve(
    @CurrentAuth() auth: AuthContext,
    @Param('schoolId') schoolId: string,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<AccessRequestSummary> {
    return this.requests.decide(auth.user, schoolId, id, 'APPROVED', requestContext(req));
  }

  @Post(':id/reject')
  @RequirePermission('teacher.manage', { schoolParam: 'schoolId' })
  reject(
    @CurrentAuth() auth: AuthContext,
    @Param('schoolId') schoolId: string,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<AccessRequestSummary> {
    return this.requests.decide(auth.user, schoolId, id, 'REJECTED', requestContext(req));
  }
}
