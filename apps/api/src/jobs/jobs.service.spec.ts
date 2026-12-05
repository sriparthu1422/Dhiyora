import { JobsService, redisOptions } from './jobs.service.js';

describe('redisOptions', () => {
  it('reads host, port, credentials, database and TLS from REDIS_URL', () => {
    expect(redisOptions('redis://localhost:6379')).toEqual({
      host: 'localhost',
      port: 6379,
      username: undefined,
      password: undefined,
      db: 0,
      tls: undefined,
    });
    expect(redisOptions('rediss://user:p%40ss@cache.example:6380/2')).toEqual({
      host: 'cache.example',
      port: 6380,
      username: 'user',
      password: 'p@ss',
      db: 2,
      tls: {},
    });
  });
});

describe('JobsService when Redis is unreachable (S10-7)', () => {
  it('reports Redis down and refuses jobs quickly instead of failing the request', async () => {
    // Nothing listens on this port.
    const values: Record<string, string> = {
      REDIS_URL: 'redis://127.0.0.1:6399',
      NODE_ENV: 'test',
    };
    const config = { get: (key: string) => values[key] } as unknown as ConstructorParameters<
      typeof JobsService
    >[0];
    const jobs = new JobsService(config);
    const started = Date.now();
    await expect(jobs.enqueue('notify.quiz-published', { quizId: 'q1' })).resolves.toBe(false);
    await expect(jobs.ping()).resolves.toBe(false);
    expect(Date.now() - started).toBeLessThan(6_000);
    await jobs.onModuleDestroy();
  }, 15_000);
});
