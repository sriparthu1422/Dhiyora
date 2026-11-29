import { describe, expect, it } from 'vitest';
import { isPublicPath, safeNextPath } from './auth-routes';

describe('auth routes', () => {
  it('treats only the login and status pages as public', () => {
    expect(isPublicPath('/login')).toBe(true);
    expect(isPublicPath('/status')).toBe(true);
    expect(isPublicPath('/')).toBe(false);
    expect(isPublicPath('/loginx')).toBe(false);
    expect(isPublicPath('/teacher')).toBe(false);
  });

  it('accepts same-site relative return paths', () => {
    expect(safeNextPath('/teacher/classes?tab=1')).toBe('/teacher/classes?tab=1');
  });

  it('rejects open redirects and falls back to home', () => {
    expect(safeNextPath('https://evil.example')).toBe('/');
    expect(safeNextPath('//evil.example')).toBe('/');
    expect(safeNextPath('/\\evil.example')).toBe('/');
    expect(safeNextPath(null)).toBe('/');
    expect(safeNextPath('/login')).toBe('/');
  });
});
