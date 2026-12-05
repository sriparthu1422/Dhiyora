import type { AuthUser } from '@dhiyora/types';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthContext, RequestContext } from './auth.types.js';
import { generateToken, hashToken, isWellFormedToken } from './tokens.js';

const USER_WITH_ROLES = {
  roles: { select: { schoolId: true, role: { select: { name: true } } } },
} satisfies Prisma.UserInclude;

export type UserWithRoles = Prisma.UserGetPayload<{ include: typeof USER_WITH_ROLES }>;

/** Only refresh `lastUsedAt` when it is older than this, to avoid a write on every request. */
const LAST_USED_REFRESH_MS = 5 * 60 * 1000;

/** Server-side sessions: random token in an HttpOnly cookie, SHA-256 hash in the database. */
@Injectable()
export class SessionService {
  private readonly ttlMs: number;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService<Env, true>,
  ) {
    this.ttlMs = config.get('SESSION_TTL_HOURS', { infer: true }) * 60 * 60 * 1000;
  }

  static readonly userInclude = USER_WITH_ROLES;

  static toAuthUser(user: UserWithRoles): AuthUser {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      avatarUrl: user.avatarUrl,
      status: user.status,
      roles: user.roles.map((r) => ({ role: r.role.name, schoolId: r.schoolId })),
    };
  }

  async create(
    userId: string,
    context: RequestContext,
  ): Promise<{ token: string; expiresAt: Date }> {
    const token = generateToken();
    const expiresAt = new Date(Date.now() + this.ttlMs);
    await this.prisma.session.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        expiresAt,
        ipAddress: context.ipAddress,
        userAgent: context.userAgent?.slice(0, 512) ?? null,
        lastUsedAt: new Date(),
      },
    });
    return { token, expiresAt };
  }

  /** Returns the session's auth context, or null if the token is unknown, revoked or expired. */
  async validate(token: string): Promise<AuthContext | null> {
    if (!isWellFormedToken(token)) return null;
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { include: USER_WITH_ROLES } },
    });
    const now = Date.now();
    if (!session || session.revokedAt || session.expiresAt.getTime() <= now) {
      return null;
    }
    if (!session.lastUsedAt || now - session.lastUsedAt.getTime() > LAST_USED_REFRESH_MS) {
      await this.prisma.session.update({
        where: { id: session.id },
        data: { lastUsedAt: new Date(now) },
      });
    }
    return { sessionId: session.id, user: SessionService.toAuthUser(session.user) };
  }

  /** Revokes the session a token belongs to, if any (used when a browser signs in again). */
  async revokeByToken(token: string | undefined): Promise<void> {
    if (!isWellFormedToken(token)) return;
    await this.prisma.session.updateMany({
      where: { tokenHash: hashToken(token), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revoke(sessionId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
