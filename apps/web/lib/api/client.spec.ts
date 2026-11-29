import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch, getCsrfToken } from './client';

const TOKEN = 'A'.repeat(43);

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status });
}

describe('API client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches a CSRF token when no cookie is present', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(200, { csrfToken: TOKEN }));
    await expect(getCsrfToken(fetchImpl)).resolves.toBe(TOKEN);
    expect(fetchImpl).toHaveBeenCalledWith('/api/auth/csrf', { credentials: 'same-origin' });
  });

  it('reuses the CSRF cookie when present', async () => {
    vi.stubGlobal('document', { cookie: `other=1; dhiyora_csrf=${TOKEN}` });
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(getCsrfToken(fetchImpl)).resolves.toBe(TOKEN);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('sends the CSRF header and JSON body on POST', async () => {
    vi.stubGlobal('document', { cookie: `dhiyora_csrf=${TOKEN}` });
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, { ok: true }));
    await apiFetch('/auth/google', { method: 'POST', body: { credential: 'c' } }, fetchImpl);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('/api/auth/google');
    expect(init?.headers).toMatchObject({
      'x-csrf-token': TOKEN,
      'content-type': 'application/json',
    });
    expect(init?.body).toBe(JSON.stringify({ credential: 'c' }));
    expect(init?.credentials).toBe('same-origin');
  });

  it('does not send a CSRF header on GET', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(200, {}));
    await apiFetch('/auth/me', {}, fetchImpl);
    expect(fetchImpl.mock.calls[0]![1]?.headers).not.toHaveProperty('x-csrf-token');
  });

  it('returns undefined for 204 responses', async () => {
    vi.stubGlobal('document', { cookie: `dhiyora_csrf=${TOKEN}` });
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    await expect(apiFetch('/auth/logout', { method: 'POST' }, fetchImpl)).resolves.toBeUndefined();
  });

  it('throws ApiError with the API message and status', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse(403, { statusCode: 403, message: 'Not verified' }));
    const error = await apiFetch('/auth/me', {}, fetchImpl).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 403, message: 'Not verified' });
  });
});
