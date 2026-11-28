import { Test } from '@nestjs/testing';
import { healthResponseSchema } from '@dhiyora/validation';
import { PrismaService } from '../prisma/prisma.service.js';
import { HealthService } from './health.service.js';

describe('HealthService', () => {
  const queryRaw = vi.fn();
  let service: HealthService;

  beforeEach(async () => {
    queryRaw.mockReset();
    const moduleRef = await Test.createTestingModule({
      providers: [HealthService, { provide: PrismaService, useValue: { $queryRaw: queryRaw } }],
    }).compile();
    service = moduleRef.get(HealthService);
  });

  it('reports ok when the database responds', async () => {
    queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    const result = await service.check();
    expect(result.status).toBe('ok');
    expect(result.checks.database).toBe('up');
    expect(healthResponseSchema.safeParse(result).success).toBe(true);
  });

  it('reports degraded when the database is unreachable', async () => {
    queryRaw.mockRejectedValue(new Error('connection refused'));
    const result = await service.check();
    expect(result.status).toBe('degraded');
    expect(result.checks.database).toBe('down');
  });

  it('does not leak error details in the response', async () => {
    queryRaw.mockRejectedValue(new Error('password authentication failed for user "secret"'));
    const result = await service.check();
    expect(JSON.stringify(result)).not.toContain('secret');
  });
});
