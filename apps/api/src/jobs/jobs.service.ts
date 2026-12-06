import {
  Global,
  Injectable,
  Logger,
  Module,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type ConnectionOptions, type Job, Queue, Worker } from 'bullmq';
import type { Env } from '../config/env.js';

/** Data carried by each kind of job. */
export interface JobDataMap {
  'notify.assignment-published': { assignmentId: string };
  'notify.quiz-published': { quizId: string };
  'notify.assignment-returned': { submissionId: string; returnedAt: string };
  /** Live classes (Sprint 13). */
  'notify.live-schedule-changed': {
    liveSessionId: string;
    change: 'scheduled' | 'moved' | 'cancelled';
    changedAt: string;
  };
  'notify.live-starting': { liveSessionId: string };
  /** S10-7: every 15 minutes — "due soon" reminders and closing quiz attempts whose time ran out. */
  sweep: Record<string, never>;
}

export type JobName = keyof JobDataMap;
type Handler<K extends JobName> = (data: JobDataMap[K]) => Promise<void>;

const QUEUE_NAME = 'jobs';
export const SWEEP_EVERY_MS = 15 * 60_000;
/** Give up on adding a job quickly when Redis is unreachable; the request carries on (S10-7). */
const ENQUEUE_TIMEOUT_MS = 2_000;

/**
 * Background jobs on Redis with BullMQ (S10-7), inside the API process (modular monolith).
 * Failed jobs are retried with growing delays. Keys are prefixed with NODE_ENV so the development
 * server and the automated tests never take each other's jobs.
 */
@Injectable()
export class JobsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private readonly handlers = new Map<JobName, Handler<JobName>>();
  private readonly queue: Queue;
  private worker: Worker | null = null;
  private lastRedisError = 0;

  constructor(private readonly config: ConfigService<Env, true>) {
    this.queue = new Queue(QUEUE_NAME, {
      connection: {
        ...redisOptions(config.get('REDIS_URL', { infer: true })),
        // Fail fast instead of queueing commands while Redis is down.
        enableOfflineQueue: false,
      },
      prefix: this.prefix(),
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: 'exponential', delay: 2_000 },
        removeOnComplete: { count: 1_000 },
        removeOnFail: { count: 5_000 },
      },
    });
    this.queue.on('error', (error) => this.redisError(error));
  }

  /** Registers the code that runs a kind of job (one handler per name). */
  handle<K extends JobName>(name: K, handler: Handler<K>): void {
    this.handlers.set(name, handler as Handler<JobName>);
  }

  /** Adds a job. Returns false (and logs) when Redis is unavailable; never throws. */
  async enqueue<K extends JobName>(name: K, data: JobDataMap[K]): Promise<boolean> {
    try {
      await withTimeout(this.queue.add(name, data), ENQUEUE_TIMEOUT_MS);
      return true;
    } catch (error) {
      this.logger.error(`Could not queue ${name}: ${messageOf(error)}`);
      return false;
    }
  }

  /** Runs a job's handler now, in this process (the sweep in tests; not retried). */
  async runNow<K extends JobName>(name: K, data: JobDataMap[K]): Promise<void> {
    const handler = this.handlers.get(name);
    if (!handler) throw new Error(`No handler for job ${name}`);
    await handler(data);
  }

  /** Whether Redis answers. */
  async ping(): Promise<boolean> {
    try {
      const client = await withTimeout(this.queue.client, ENQUEUE_TIMEOUT_MS);
      // A harmless read (the client interface has no PING); it fails fast while Redis is down.
      await withTimeout(client.get(`${this.prefix()}:health`), ENQUEUE_TIMEOUT_MS);
      return true;
    } catch {
      return false;
    }
  }

  /** Waits until no job is waiting or running (automated tests). */
  async idle(timeoutMs = 10_000): Promise<void> {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      const counts = await this.queue.getJobCounts('waiting', 'active', 'delayed', 'prioritized');
      if (Object.values(counts).every((n) => n === 0)) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error('Background jobs did not finish in time');
  }

  async onApplicationBootstrap(): Promise<void> {
    this.worker = new Worker(QUEUE_NAME, (job: Job) => this.process(job), {
      connection: redisOptions(this.config.get('REDIS_URL', { infer: true })),
      prefix: this.prefix(),
      concurrency: 5,
    });
    this.worker.on('error', (error) => this.redisError(error));
    this.worker.on('failed', (job, error) =>
      this.logger.warn(
        `Job ${job?.name ?? '?'} failed (attempt ${job?.attemptsMade ?? '?'}): ${error.message}`,
      ),
    );
    // Automated tests run the sweep themselves (runNow) so that it never runs in the middle of one.
    if (this.config.get('NODE_ENV', { infer: true }) !== 'test') {
      try {
        await withTimeout(
          this.queue.upsertJobScheduler('sweep', { every: SWEEP_EVERY_MS }, { name: 'sweep' }),
          ENQUEUE_TIMEOUT_MS,
        );
      } catch (error) {
        this.logger.error(`Could not schedule the sweep job: ${messageOf(error)}`);
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue.close();
  }

  private async process(job: Job): Promise<void> {
    const handler = this.handlers.get(job.name as JobName);
    if (!handler) throw new Error(`No handler for job ${job.name}`);
    await handler(job.data as JobDataMap[JobName]);
  }

  private prefix(): string {
    return `dhiyora:${this.config.get('NODE_ENV', { infer: true })}`;
  }

  /** Logs Redis connection errors at most once a minute. */
  private redisError(error: Error): void {
    if (Date.now() - this.lastRedisError < 60_000) return;
    this.lastRedisError = Date.now();
    this.logger.error(`Redis unavailable: ${error.message}`);
  }
}

/** `redis://user:password@host:port/db` (or `rediss://` for TLS) as connection options. */
export function redisOptions(url: string): ConnectionOptions {
  const parsed = new URL(url);
  const db = Number(parsed.pathname.slice(1) || 0);
  return {
    host: parsed.hostname,
    port: Number(parsed.port || 6379),
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    db: Number.isInteger(db) ? db : 0,
    tls: parsed.protocol === 'rediss:' ? {} : undefined,
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

@Global()
@Module({ providers: [JobsService], exports: [JobsService] })
export class JobsModule {}
