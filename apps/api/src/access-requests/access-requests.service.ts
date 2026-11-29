import type {
  AccessRequestStatus,
  AccessRequestSummary,
  AuthUser,
  CreateAccessRequestRequest,
} from '@dhiyora/types';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { hasSchoolRole } from '../access/permissions.js';
import { MembershipService } from '../access/membership.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

const SUMMARY_INCLUDE = {
  user: { select: { id: true, name: true, email: true } },
  school: { select: { id: true, name: true } },
} satisfies Prisma.AccessRequestInclude;

type RequestWithRelations = Prisma.AccessRequestGetPayload<{ include: typeof SUMMARY_INCLUDE }>;

/** Teacher access requests: a signed-in user asks a school for the TEACHER role; a school admin decides. */
@Injectable()
export class AccessRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly membership: MembershipService,
    private readonly audit: AuditService,
  ) {}

  async create(
    user: AuthUser,
    input: CreateAccessRequestRequest,
    context: RequestContext,
  ): Promise<AccessRequestSummary> {
    const school = await this.prisma.school.findUnique({ where: { code: input.schoolCode } });
    if (!school || school.status !== 'ACTIVE') {
      throw new NotFoundException('No school was found with this code');
    }
    if (hasSchoolRole(user, 'TEACHER', school.id)) {
      throw new ConflictException('You are already a teacher at this school');
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const request = await tx.accessRequest.create({
          data: {
            userId: user.id,
            schoolId: school.id,
            role: 'TEACHER',
            message: input.message || null,
          },
          include: SUMMARY_INCLUDE,
        });
        await this.audit.record(
          {
            actorId: user.id,
            schoolId: school.id,
            action: 'access_request.create',
            entityType: 'AccessRequest',
            entityId: request.id,
            after: { role: 'TEACHER' },
            context,
          },
          tx,
        );
        return toSummary(request);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('You already have a pending request for this school');
      }
      throw error;
    }
  }

  async listMine(user: AuthUser): Promise<AccessRequestSummary[]> {
    const requests = await this.prisma.accessRequest.findMany({
      where: { userId: user.id },
      include: SUMMARY_INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return requests.map(toSummary);
  }

  async listForSchool(
    schoolId: string,
    status?: AccessRequestStatus,
  ): Promise<AccessRequestSummary[]> {
    const requests = await this.prisma.accessRequest.findMany({
      where: { schoolId, ...(status ? { status } : {}) },
      include: SUMMARY_INCLUDE,
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    return requests.map(toSummary);
  }

  async decide(
    actor: AuthUser,
    schoolId: string,
    id: string,
    decision: 'APPROVED' | 'REJECTED',
    context: RequestContext,
  ): Promise<AccessRequestSummary> {
    return this.prisma.$transaction(async (tx) => {
      // Scoped to the school in the URL: an admin of another school gets "not found".
      const request = await tx.accessRequest.findFirst({ where: { id, schoolId } });
      if (!request) throw new NotFoundException('Request not found');
      if (request.status !== 'PENDING') {
        throw new ConflictException(`This request was already ${request.status.toLowerCase()}`);
      }
      const updated = await tx.accessRequest.update({
        where: { id },
        data: { status: decision, decidedById: actor.id, decidedAt: new Date() },
        include: SUMMARY_INCLUDE,
      });
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId,
          action: decision === 'APPROVED' ? 'access_request.approve' : 'access_request.reject',
          entityType: 'AccessRequest',
          entityId: id,
          before: { status: 'PENDING' },
          after: { status: decision },
          context,
        },
        tx,
      );
      if (decision === 'APPROVED') {
        await this.membership.grantRole(tx, {
          userId: request.userId,
          schoolId,
          role: request.role,
          actorId: actor.id,
          via: `access-request:${id}`,
          context,
        });
      }
      return toSummary(updated);
    });
  }
}

function toSummary(r: RequestWithRelations): AccessRequestSummary {
  return {
    id: r.id,
    user: r.user,
    school: r.school,
    role: r.role,
    status: r.status,
    message: r.message,
    createdAt: r.createdAt.toISOString(),
    decidedAt: r.decidedAt?.toISOString() ?? null,
  };
}
