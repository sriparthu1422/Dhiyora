import type { HealthCheckStatus, HealthResponse } from '@dhiyora/types';
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(private readonly prisma: PrismaService) {}

  async check(): Promise<HealthResponse> {
    const database = await this.checkDatabase();
    return {
      status: database === 'up' ? 'ok' : 'degraded',
      service: 'dhiyora-api',
      checks: { database },
      timestamp: new Date().toISOString(),
    };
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
