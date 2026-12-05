import type {
  ClassInvitation,
  ClassInvitationsResponse,
  CreateClassInvitationRequest,
  CreateInvitationRequest,
  MyInvitationsResponse,
  SchoolInvitation,
  SchoolInvitationsResponse,
} from '@dhiyora/types';
import { createClassInvitationSchema, createInvitationSchema } from '@dhiyora/validation';
import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermission } from '../access/require-permission.decorator.js';
import type { AuthContext } from '../auth/auth.types.js';
import { CurrentAuth } from '../auth/decorators.js';
import { requestContext } from '../auth/request-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { InvitationsService } from './invitations.service.js';

/** School administrators manage invitations for their school. */
@Controller('schools/:schoolId/invitations')
export class SchoolInvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Post()
  @RequirePermission('teacher.manage', { schoolParam: 'schoolId' })
  create(
    @CurrentAuth() auth: AuthContext,
    @Param('schoolId') schoolId: string,
    @Body(new ZodValidationPipe(createInvitationSchema)) body: CreateInvitationRequest,
    @Req() req: Request,
  ): Promise<SchoolInvitation> {
    return this.invitations.create(auth.user, schoolId, body, requestContext(req));
  }

  @Get()
  @RequirePermission('teacher.manage', { schoolParam: 'schoolId' })
  async list(@Param('schoolId') schoolId: string): Promise<SchoolInvitationsResponse> {
    return { invitations: await this.invitations.listForSchool(schoolId) };
  }

  @Post(':id/revoke')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('teacher.manage', { schoolParam: 'schoolId' })
  revoke(
    @CurrentAuth() auth: AuthContext,
    @Param('schoolId') schoolId: string,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.invitations.revoke(auth.user, schoolId, id, requestContext(req));
  }
}

/** The signed-in user's own invitations (matched by Google-verified email). */
@Controller('me/invitations')
export class MyInvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Get()
  async list(@CurrentAuth() auth: AuthContext): Promise<MyInvitationsResponse> {
    return { invitations: await this.invitations.listMine(auth.user) };
  }

  @Post(':id/accept')
  @HttpCode(HttpStatus.NO_CONTENT)
  accept(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.invitations.accept(auth.user, id, requestContext(req));
  }

  @Post(':id/decline')
  @HttpCode(HttpStatus.NO_CONTENT)
  decline(
    @CurrentAuth() auth: AuthContext,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.invitations.decline(auth.user, id, requestContext(req));
  }
}

/** A teacher invites students to one of their classes (checked against the class's school). */
@Controller('classes/:classId/invitations')
export class ClassInvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Body(new ZodValidationPipe(createClassInvitationSchema)) body: CreateClassInvitationRequest,
    @Req() req: Request,
  ): Promise<ClassInvitation> {
    return this.invitations.createForClass(auth.user, classId, body.email, requestContext(req));
  }

  @Get()
  async list(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
  ): Promise<ClassInvitationsResponse> {
    return { invitations: await this.invitations.listForClass(auth.user, classId) };
  }

  @Post(':id/revoke')
  @HttpCode(HttpStatus.NO_CONTENT)
  revoke(
    @CurrentAuth() auth: AuthContext,
    @Param('classId') classId: string,
    @Param('id') id: string,
    @Req() req: Request,
  ): Promise<void> {
    return this.invitations.revokeForClass(auth.user, classId, id, requestContext(req));
  }
}
