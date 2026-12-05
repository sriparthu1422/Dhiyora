import type { Request } from 'express';
import { accountTracker } from './rate-limits.js';

describe('accountTracker', () => {
  it('counts a signed-in request against the account, whatever its address', () => {
    const auth = { user: { id: 'user-1' } } as Request['auth'];
    expect(accountTracker({ auth, ip: '10.0.0.1' } as Request)).toBe('user:user-1');
    expect(accountTracker({ auth, ip: '10.0.0.2' } as Request)).toBe('user:user-1');
  });

  it('falls back to the address when nobody is signed in', () => {
    expect(accountTracker({ ip: '10.0.0.1' } as Request)).toBe('ip:10.0.0.1');
  });
});
