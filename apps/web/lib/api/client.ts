import { CSRF_COOKIE, CSRF_HEADER } from '@dhiyora/types';
import { csrfResponseSchema } from '@dhiyora/validation';

/** Error thrown for non-2xx API responses. `status` is the HTTP status code. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const match = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
  return match?.slice(name.length + 1);
}

/** Returns the CSRF token from its cookie, fetching a new one from the API if needed. */
export async function getCsrfToken(fetchImpl: typeof fetch = fetch): Promise<string> {
  const existing = readCookie(CSRF_COOKIE);
  if (existing) return existing;
  const res = await fetchImpl('/api/auth/csrf', { credentials: 'same-origin' });
  if (!res.ok) throw new ApiError(res.status, 'Could not start a secure session');
  return csrfResponseSchema.parse(await res.json()).csrfToken;
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: unknown };
    if (typeof body.message === 'string') return body.message;
  } catch {
    // Not JSON — fall through.
  }
  return `Request failed (HTTP ${res.status})`;
}

/**
 * Calls the Dhiyora API through the same-origin /api proxy. Sends cookies, adds the CSRF header
 * to state-changing requests, and throws ApiError for non-2xx responses.
 */
export async function apiFetch<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = { accept: 'application/json' };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (UNSAFE_METHODS.has(method)) headers[CSRF_HEADER] = await getCsrfToken(fetchImpl);

  const res = await fetchImpl(`/api${path}`, {
    method,
    headers,
    credentials: 'same-origin',
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!res.ok) throw new ApiError(res.status, await errorMessage(res));
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
