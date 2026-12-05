import { SESSION_COOKIE } from '@dhiyora/types';
import { type NextRequest, NextResponse } from 'next/server';
import { isPublicPath } from './lib/auth-routes';

/**
 * Optimistic check only: send visitors without a session cookie to the login page.
 * The API validates the session on every request; this never grants access by itself.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (isPublicPath(pathname) || request.cookies.has(SESSION_COOKIE)) {
    return NextResponse.next();
  }
  const login = new URL('/login', request.url);
  if (pathname !== '/') login.searchParams.set('next', `${pathname}${search}`);
  return NextResponse.redirect(login);
}

export const config = {
  // Everything except the API proxy, Next.js internals and static files.
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|.*\\.[a-zA-Z0-9]+$).*)'],
};
