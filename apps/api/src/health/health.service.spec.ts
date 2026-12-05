import { Test } from '@nestjs/testing';
import { healthResponseSchema } from '@dhiyora/validation';
import { JobsService } from '../jobs/jobs.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { HealthService } from './health.service.js';

describe('HealthService', () => {
  const queryRaw = vi.fn();
  const ping = vi.fn();
  let service: HealthService;

  beforeEach(async () => {
    queryRaw.mockReset();
    ping.mockReset().mockResolvedValue(true);
    const moduleRef = await Test.createTestingModule({
      providers: [
        HealthService,
        { provide: PrismaService, useValue: { $queryRaw: queryRaw } },
        { provide: JobsService, useValue: { ping } },
      ],
    }).compile();
    service = moduleRef.get(HealthService);
  });

  it('reports ok when the database responds', async () => {
    queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    const result = await service.check();
    expect(result.status).toBe('ok');
    expect(result.checks).toEqual({ database: 'up', redis: 'up' });
    expect(healthResponseSchema.safeParse(result).success).toBe(true);
  });

  it('reports degraded when the database is unreachable', async () => {
    queryRaw.mockRejectedValue(new Error('connection refused'));
    const result = await service.check();
    expect(result.status).toBe('degraded');
    expect(result.checks.database).toBe('down');
  });

  it('reports degraded when Redis is unreachable', async () => {
    queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    ping.mockResolvedValue(false);
    const result = await service.check();
    expect(result.status).toBe('degraded');
    expect(result.checks).toEqual({ database: 'up', redis: 'down' });
  });

  it('does not leak error details in the response', async () => {
    queryRaw.mockRejectedValue(new Error('password authentication failed for user "secret"'));
    const result = await service.check();
    expect(JSON.stringify(result)).not.toContain('secret');
  });
});
