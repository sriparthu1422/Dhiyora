import { UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { OAuth2Client } from 'google-auth-library';
import type { Env } from '../config/env.js';
import { GoogleAuthLibraryVerifier } from './google-identity.verifier.js';

describe('GoogleAuthLibraryVerifier', () => {
  const clientId = '123456789012-abc.apps.googleusercontent.com';
  const config = { get: () => clientId } as unknown as ConfigService<Env, true>;
  let verifier: GoogleAuthLibraryVerifier;

  function mockPayload(payload: Record<string, unknown> | undefined) {
    return vi
      .spyOn(OAuth2Client.prototype, 'verifyIdToken')
      .mockResolvedValue({ getPayload: () => payload } as never);
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    verifier = new GoogleAuthLibraryVerifier(config);
  });

  it('verifies the token against our client ID and maps the claims', async () => {
    const spy = mockPayload({
      sub: '1001',
      email: 'teacher@school.test',
      email_verified: true,
      name: 'Asha Teacher',
      picture: 'https://example.test/a.png',
      hd: 'school.test',
    });
    await expect(verifier.verify('id-token')).resolves.toEqual({
      subject: '1001',
      email: 'teacher@school.test',
      emailVerified: true,
      name: 'Asha Teacher',
      picture: 'https://example.test/a.png',
      hostedDomain: 'school.test',
    });
    expect(spy).toHaveBeenCalledWith({ idToken: 'id-token', audience: clientId });
  });

  it('treats a missing email_verified claim as unverified', async () => {
    mockPayload({ sub: '1', email: 'a@b.test' });
    await expect(verifier.verify('t')).resolves.toMatchObject({
      emailVerified: false,
      name: 'a@b.test',
      hostedDomain: null,
    });
  });

  it('rejects a token that fails verification with 401', async () => {
    vi.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockRejectedValue(
      new Error('Wrong audience'),
    );
    await expect(verifier.verify('bad')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a payload without subject or email', async () => {
    mockPayload({ email: 'a@b.test' });
    await expect(verifier.verify('t')).rejects.toBeInstanceOf(UnauthorizedException);
    mockPayload(undefined);
    await expect(verifier.verify('t')).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
