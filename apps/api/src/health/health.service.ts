import type { HealthCheckStatus, HealthResponse } from '@dhiyora/types';
import { Injectable, Logger } from '@nestjs/common';
import { JobsService } from '../jobs/jobs.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
  ) {}

  async check(): Promise<HealthResponse> {
    const [database, redis] = await Promise.all([this.checkDatabase(), this.checkRedis()]);
    return {
      status: database === 'up' && redis === 'up' ? 'ok' : 'degraded',
      service: 'dhiyora-api',
      checks: { database, redis },
      timestamp: new Date().toISOString(),
    };
  }

  /** Redis carries background jobs (S10-7); without it notifications wait. */
  private async checkRedis(): Promise<HealthCheckStatus> {
    return (await this.jobs.ping()) ? 'up' : 'down';
  }

  private async checkDatabase(): Promise<HealthCheckStatus> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return 'up';
    } catch (error) {
      // Logged server-side only; the response never includes connection details.
      this.logger.error(
        'Database health check failed',
        error instanceof Error ? error.stack : error,
      );
      return 'down';
    }
  }
}
