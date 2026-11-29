import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuth2Client } from 'google-auth-library';
import type { Env } from '../config/env.js';

/** Identity claims taken from a verified Google ID token. */
export interface VerifiedGoogleIdentity {
  /** Google subject ID (`sub`) — the stable account identifier. */
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture: string | null;
  /** Google Workspace domain (`hd`), when the account belongs to one. */
  hostedDomain: string | null;
}

/**
 * Verifies a Google ID token. Abstract so tests can substitute a fake
 * (no dependency on Google's servers in automated tests).
 */
export abstract class GoogleIdentityVerifier {
  abstract verify(idToken: string): Promise<VerifiedGoogleIdentity>;
}

/**
 * Production verifier using google-auth-library: checks the token signature against Google's
 * public keys, the issuer (accounts.google.com), the expiry, and that the audience is our client ID.
 */
@Injectable()
export class GoogleAuthLibraryVerifier extends GoogleIdentityVerifier {
  private readonly logger = new Logger(GoogleAuthLibraryVerifier.name);
  private readonly client = new OAuth2Client();
  private readonly clientId: string;

  constructor(config: ConfigService<Env, true>) {
    super();
    this.clientId = config.get('GOOGLE_CLIENT_ID', { infer: true });
  }

  async verify(idToken: string): Promise<VerifiedGoogleIdentity> {
    let payload;
    try {
      const ticket = await this.client.verifyIdToken({ idToken, audience: this.clientId });
      payload = ticket.getPayload();
    } catch (error) {
      this.logger.warn(
        `Google ID token rejected: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      throw new UnauthorizedException('Invalid Google credential');
    }
    if (!payload?.sub || !payload.email) {
      throw new UnauthorizedException('Invalid Google credential');
    }
    return {
      subject: payload.sub,
      email: payload.email,
      emailVerified: payload.email_verified === true,
      name: payload.name?.trim() || payload.email,
      picture: payload.picture ?? null,
      hostedDomain: payload.hd ?? null,
    };
  }
}
