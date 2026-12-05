import { describe, expect, it, vi } from 'vitest';
import { fetchHealth } from './health';

function fakeFetch(status: number, body: unknown) {
  return vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }),
    );
}

const okBody = {
  status: 'ok',
  service: 'dhiyora-api',
  checks: { database: 'up', redis: 'up' },
  timestamp: '2026-11-28T10:00:00.000Z',
};

describe('fetchHealth', () => {
  it('calls the same-origin /api/health endpoint', async () => {
    const fetchImpl = fakeFetch(200, okBody);
    await fetchHealth(fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith('/api/health', { cache: 'no-store' });
  });

  it('returns the parsed body on 200', async () => {
    await expect(fetchHealth(fakeFetch(200, okBody))).resolves.toEqual(okBody);
  });

  it('returns a degraded body on 503', async () => {
    const degraded = { ...okBody, status: 'degraded', checks: { database: 'down', redis: 'up' } };
    await expect(fetchHealth(fakeFetch(503, degraded))).resolves.toEqual(degraded);
  });

  it('throws when the API is unreachable (non-JSON proxy error)', async () => {
    await expect(fetchHealth(fakeFetch(500, 'Internal Server Error'))).rejects.toThrow(
      /unreachable/,
    );
  });

  it('throws on an unexpected body', async () => {
    await expect(fetchHealth(fakeFetch(200, { hello: 'world' }))).rejects.toThrow(/Unexpected/);
  });
});
