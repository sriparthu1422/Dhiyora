import { CSRF_COOKIE, SESSION_COOKIE } from '@dhiyora/types';
import type { CookieOptions, Request, Response } from 'express';

/**
 * Session cookie: HttpOnly (not readable by JavaScript), SameSite=Lax, host-only, Secure in production.
 * CSRF cookie: readable by the web app so it can echo it in the X-CSRF-Token header.
 */
function baseOptions(production: boolean): CookieOptions {
  return { secure: production, path: '/' };
}

export function setSessionCookie(
  res: Response,
  token: string,
  expiresAt: Date,
  production: boolean,
): void {
  res.cookie(SESSION_COOKIE, token, {
    ...baseOptions(production),
    httpOnly: true,
    sameSite: 'lax',
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: Response, production: boolean): void {
  res.clearCookie(SESSION_COOKIE, { ...baseOptions(production), httpOnly: true, sameSite: 'lax' });
}

export function setCsrfCookie(res: Response, token: string, production: boolean): void {
  res.cookie(CSRF_COOKIE, token, {
    ...baseOptions(production),
    httpOnly: false,
    sameSite: 'strict',
  });
}

export function readCookie(req: Request, name: string): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[name];
  return typeof value === 'string' ? value : undefined;
}
