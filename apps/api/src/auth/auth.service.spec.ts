import { canLinkByEmail } from './auth.service.js';
import type { VerifiedGoogleIdentity } from './google-identity.verifier.js';

describe('canLinkByEmail', () => {
  const base: VerifiedGoogleIdentity = {
    subject: '1',
    email: 'someone@gmail.com',
    emailVerified: true,
    name: 'Someone',
    picture: null,
    hostedDomain: null,
  };

  it('allows verified Gmail accounts', () => {
    expect(canLinkByEmail(base)).toBe(true);
  });

  it('allows verified Google Workspace accounts', () => {
    expect(canLinkByEmail({ ...base, email: 'a@school.edu', hostedDomain: 'school.edu' })).toBe(
      true,
    );
  });

  it('refuses consumer Google accounts on other email providers', () => {
    expect(canLinkByEmail({ ...base, email: 'a@yahoo.example' })).toBe(false);
  });

  it('refuses unverified emails', () => {
    expect(canLinkByEmail({ ...base, emailVerified: false })).toBe(false);
  });
});
