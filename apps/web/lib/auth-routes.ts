/** Pages reachable without signing in. Every other page requires a session. */
export const PUBLIC_PATHS = ['/login', '/status'] as const;

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Where to go after signing in. Only same-site relative paths are accepted
 * (prevents open redirects such as ?next=https://evil.example).
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) {
    return '/';
  }
  return isPublicPath(next) ? '/' : next;
}
