/**
 * API contract for `GET /api/health`.
 * Shared by the NestJS API (producer) and the Next.js web app (consumer).
 */

/** Status of a single dependency check. */
export type HealthCheckStatus = 'up' | 'down';

/** Overall service status: `ok` when every check is up, otherwise `degraded`. */
export type OverallHealthStatus = 'ok' | 'degraded';

export interface HealthResponse {
  status: OverallHealthStatus;
  service: 'dhiyora-api';
  checks: {
    database: HealthCheckStatus;
    /** Redis, used for background jobs such as notifications (Sprint 10). */
    redis: HealthCheckStatus;
  };
  /** ISO-8601 timestamp of when the check ran. */
  timestamp: string;
}
