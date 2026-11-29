import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import type { Env } from '../config/env.js';
import type { AuthService } from './auth.service.js';
import type { SessionService } from './session.service.js';
import { TestAuthController } from './test-auth.controller.js';

function configWith(values: Partial<Env>) {
  return { get: (key: keyof Env) => values[key] } as unknown as ConfigService<Env, true>;
}

describe('TestAuthController', () => {
  const signInForTest = vi.fn();
  const auth = { signInForTest } as unknown as AuthService;
  const sessions = { revokeByToken: vi.fn() } as unknown as SessionService;
  const req = { ip: '127.0.0.1', get: () => 'vitest', cookies: {} } as unknown as Request;
  const res = { cookie: vi.fn() } as unknown as Response;
  const body = { email: 'a@b.test', name: 'A' };

  beforeEach(() => signInForTest.mockReset());

  it('responds 404 when AUTH_TEST_MODE is off', async () => {
    const controller = new TestAuthController(
      auth,
      sessions,
      configWith({ AUTH_TEST_MODE: false, NODE_ENV: 'development' }),
    );
    await expect(controller.testLogin(body, req, res)).rejects.toBeInstanceOf(NotFoundException);
    expect(signInForTest).not.toHaveBeenCalled();
  });

  it('responds 404 in production even if AUTH_TEST_MODE were set', async () => {
    const controller = new TestAuthController(
      auth,
      sessions,
      configWith({ AUTH_TEST_MODE: true, NODE_ENV: 'production' }),
    );
    await expect(controller.testLogin(body, req, res)).rejects.toBeInstanceOf(NotFoundException);
    expect(signInForTest).not.toHaveBeenCalled();
  });

  it('signs in when AUTH_TEST_MODE is on outside production', async () => {
    signInForTest.mockResolvedValue({ user: { id: 'u1' }, token: 't', expiresAt: new Date() });
    const controller = new TestAuthController(
      auth,
      sessions,
      configWith({ AUTH_TEST_MODE: true, NODE_ENV: 'test' }),
    );
    await expect(controller.testLogin(body, req, res)).resolves.toEqual({ user: { id: 'u1' } });
  });
});
