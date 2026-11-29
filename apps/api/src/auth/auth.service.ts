import type { AuthUser, TestLoginRequest } from '@dhiyora/types';
import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { RequestContext } from './auth.types.js';
import type { VerifiedGoogleIdentity } from './google-identity.verifier.js';
import { SessionService, type UserWithRoles } from './session.service.js';

export interface SignInResult {
  user: AuthUser;
  token: string;
  expiresAt: Date;
}

/**
 * Google sign-in: find or create the Dhiyora account for a verified Google identity, then open a
 * session. Signing in grants no access by itself — roles come from school-approved enrollment,
 * invitations and class codes (Sprints 4 and 6).
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
  ) {}

  async signInWithGoogle(
    identity: VerifiedGoogleIdentity,
    context: RequestContext,
  ): Promise<SignInResult> {
    if (!identity.emailVerified) {
      throw new ForbiddenException('Your Google account email address is not verified');
    }
    const user = await this.findOrCreateUser(identity);
    if (user.status === 'SUSPENDED') {
      throw new ForbiddenException('Your account is suspended. Contact your administrator.');
    }
    const { token, expiresAt } = await this.sessions.create(user.id, context);
    return { user: SessionService.toAuthUser(user), token, expiresAt };
  }

  /** AUTH_TEST_MODE only: sign in as a simulated, verified Google identity. */
  signInForTest(input: TestLoginRequest, context: RequestContext): Promise<SignInResult> {
    const email = input.email.toLowerCase();
    return this.signInWithGoogle(
      {
        subject: input.subject ?? `test:${email}`,
        email,
        emailVerified: true,
        name: input.name,
        picture: null,
        hostedDomain: email.split('@')[1] ?? null,
      },
      context,
    );
  }

  private async findOrCreateUser(
    identity: VerifiedGoogleIdentity,
    retry = true,
  ): Promise<UserWithRoles> {
    try {
      return await this.prisma.$transaction((tx) => this.findOrCreateUserTx(tx, identity));
    } catch (error) {
      // Two first-time sign-ins racing for the same account: the loser retries once and finds it.
      if (
        retry &&
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return this.findOrCreateUser(identity, false);
      }
      throw error;
    }
  }

  private async findOrCreateUserTx(
    tx: Prisma.TransactionClient,
    identity: VerifiedGoogleIdentity,
  ): Promise<UserWithRoles> {
    const include = SessionService.userInclude;
    const email = identity.email.toLowerCase();

    // 1. Returning user: matched by the stable Google subject ID.
    const account = await tx.externalAccount.findUnique({
      where: {
        provider_providerSubject: { provider: 'GOOGLE', providerSubject: identity.subject },
      },
    });
    if (account) {
      return tx.user.update({
        where: { id: account.userId },
        data: { avatarUrl: identity.picture },
        include,
      });
    }

    // 2. Existing Dhiyora account with this email (e.g. the seeded platform admin): link it.
    const existing = await tx.user.findUnique({
      where: { email },
      include: { externalAccounts: { where: { provider: 'GOOGLE' } } },
    });
    if (existing) {
      if (existing.externalAccounts.length > 0) {
        this.logger.warn(`Rejected sign-in: ${existing.id} is linked to another Google account`);
        throw new ForbiddenException(
          'This email address is already linked to a different Google account',
        );
      }
      if (!canLinkByEmail(identity)) {
        throw new ForbiddenException(
          'This Google account cannot be linked automatically. Contact your administrator.',
        );
      }
      await tx.externalAccount.create({
        data: {
          userId: existing.id,
          provider: 'GOOGLE',
          providerSubject: identity.subject,
          email,
        },
      });
      return tx.user.update({
        where: { id: existing.id },
        data: { avatarUrl: identity.picture },
        include,
      });
    }

    // 3. First sign-in: create the account (no roles yet).
    return tx.user.create({
      data: {
        email,
        name: identity.name,
        avatarUrl: identity.picture,
        externalAccounts: {
          create: { provider: 'GOOGLE', providerSubject: identity.subject, email },
        },
      },
      include,
    });
  }
}

/**
 * Google confirms ongoing ownership of the address for Gmail and Google Workspace accounts only,
 * so only those may be linked to a pre-existing Dhiyora account by email.
 */
export function canLinkByEmail(identity: VerifiedGoogleIdentity): boolean {
  return (
    identity.emailVerified &&
    (identity.hostedDomain !== null || identity.email.toLowerCase().endsWith('@gmail.com'))
  );
}
