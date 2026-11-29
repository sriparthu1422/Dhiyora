import type {
  AuthUser,
  CreateInvitationRequest,
  MyInvitation,
  SchoolInvitation,
} from '@dhiyora/types';
import {
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { can } from '../access/permissions.js';
import { MembershipService } from '../access/membership.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Invitations expire 14 days after they are sent (owner decision G9). */
export const INVITATION_TTL_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly membership: MembershipService,
    private readonly audit: AuditService,
  ) {}

  /** A school admin (or the platform admin) invites a teacher or administrator to the school. */
  async create(
    actor: AuthUser,
    schoolId: string,
    input: CreateInvitationRequest,
    context: RequestContext,
  ): Promise<SchoolInvitation> {
    // Inviting administrators needs user management; inviting teachers is checked by the route guard.
    if (input.role === 'ADMIN' && !can(actor, 'user.manage', schoolId)) {
      throw new ForbiddenException('You do not have permission to invite administrators');
    }
    const school = await this.prisma.school.findUnique({ where: { id: schoolId } });
    if (!school || school.status !== 'ACTIVE') throw new NotFoundException('School not found');

    const alreadyMember = await this.prisma.userRole.findFirst({
      where: { schoolId, role: { name: input.role }, user: { email: input.email } },
    });
    if (alreadyMember) {
      throw new ConflictException(`This person is already a ${input.role.toLowerCase()} here`);
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const invitation = await tx.invitation.create({
          data: {
            schoolId,
            email: input.email,
            role: input.role,
            invitedById: actor.id,
            expiresAt: new Date(Date.now() + INVITATION_TTL_DAYS * DAY_MS),
          },
          include: { invitedBy: { select: { name: true } } },
        });
        await this.audit.record(
          {
            actorId: actor.id,
            schoolId,
            action: 'invitation.create',
            entityType: 'Invitation',
            entityId: invitation.id,
            after: { email: input.email, role: input.role },
            context,
          },
          tx,
        );
        return toSchoolInvitation(invitation);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A pending invitation for this person and role already exists');
      }
      throw error;
    }
  }

  async listForSchool(schoolId: string): Promise<SchoolInvitation[]> {
    const invitations = await this.prisma.invitation.findMany({
      where: { schoolId },
      include: { invitedBy: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return invitations.map(toSchoolInvitation);
  }

  async revoke(
    actor: AuthUser,
    schoolId: string,
    id: string,
    context: RequestContext,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const invitation = await tx.invitation.findFirst({ where: { id, schoolId } });
      if (!invitation) throw new NotFoundException('Invitation not found');
      if (invitation.status !== 'PENDING') {
        throw new ConflictException('Only pending invitations can be revoked');
      }
      await tx.invitation.update({
        where: { id },
        data: { status: 'REVOKED', respondedAt: new Date() },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId,
          action: 'invitation.revoke',
          entityType: 'Invitation',
          entityId: id,
          before: { status: 'PENDING' },
          after: { status: 'REVOKED' },
          context,
        },
        tx,
      );
    });
  }

  /** Pending, unexpired invitations addressed to the user's Google-verified email. */
  async listMine(user: AuthUser): Promise<MyInvitation[]> {
    const invitations = await this.prisma.invitation.findMany({
      where: {
        email: user.email,
        status: 'PENDING',
        expiresAt: { gt: new Date() },
        school: { status: 'ACTIVE' },
      },
      include: { school: true, invitedBy: { select: { name: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return invitations.map((i) => ({
      id: i.id,
      school: { id: i.school.id, name: i.school.name },
      role: i.role,
      invitedBy: { name: i.invitedBy.name },
      expiresAt: i.expiresAt.toISOString(),
    }));
  }

  async accept(user: AuthUser, id: string, context: RequestContext): Promise<void> {
    await this.respond(user, id, 'ACCEPTED', context);
  }

  async decline(user: AuthUser, id: string, context: RequestContext): Promise<void> {
    await this.respond(user, id, 'DECLINED', context);
  }

  private async respond(
    user: AuthUser,
    id: string,
    outcome: 'ACCEPTED' | 'DECLINED',
    context: RequestContext,
  ): Promise<void> {
    const expired = await this.prisma.$transaction(async (tx) => {
      const invitation = await tx.invitation.findUnique({
        where: { id },
        include: { school: true },
      });
      // Not found and "addressed to someone else" look the same, so invitations cannot be probed.
      if (!invitation || invitation.email !== user.email) {
        throw new NotFoundException('Invitation not found');
      }
      if (invitation.status !== 'PENDING') {
        throw new ConflictException(
          `This invitation was already ${invitation.status.toLowerCase()}`,
        );
      }
      if (invitation.expiresAt.getTime() <= Date.now()) {
        await tx.invitation.update({ where: { id }, data: { status: 'EXPIRED' } });
        return true;
      }
      if (invitation.school.status !== 'ACTIVE')
        throw new NotFoundException('Invitation not found');

      await tx.invitation.update({
        where: { id },
        data: { status: outcome, respondedAt: new Date() },
      });
      await this.audit.record(
        {
          actorId: user.id,
          schoolId: invitation.schoolId,
          action: outcome === 'ACCEPTED' ? 'invitation.accept' : 'invitation.decline',
          entityType: 'Invitation',
          entityId: id,
          before: { status: 'PENDING' },
          after: { status: outcome },
          context,
        },
        tx,
      );
      if (outcome === 'ACCEPTED') {
        await this.membership.grantRole(tx, {
          userId: user.id,
          schoolId: invitation.schoolId,
          role: invitation.role,
          actorId: user.id,
          via: `invitation:${id}`,
          context,
        });
      }
      return false;
    });
    if (expired) throw new GoneException('This invitation has expired. Ask for a new one.');
  }
}

function toSchoolInvitation(i: {
  id: string;
  email: string;
  role: SchoolInvitation['role'];
  status: SchoolInvitation['status'];
  expiresAt: Date;
  createdAt: Date;
  invitedBy: { name: string };
}): SchoolInvitation {
  return {
    id: i.id,
    email: i.email,
    role: i.role,
    status: i.status,
    expiresAt: i.expiresAt.toISOString(),
    createdAt: i.createdAt.toISOString(),
    invitedBy: { name: i.invitedBy.name },
  };
}
