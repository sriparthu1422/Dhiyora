import { Injectable, Module, type OnModuleInit } from '@nestjs/common';
import { DomainEvents } from '../events/domain-events.js';
import { JobsService } from '../jobs/jobs.service.js';
import { QuizzesModule } from '../quizzes/quizzes.module.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';

/**
 * Connects domain events to background jobs (S10-7): the request that published or returned
 * something only queues a job; the job sends the notifications, with retries.
 */
@Injectable()
export class NotificationTriggers implements OnModuleInit {
  constructor(
    private readonly events: DomainEvents,
    private readonly jobs: JobsService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.jobs.handle('notify.assignment-published', async ({ assignmentId }) => {
      await this.notifications.assignmentPublished(assignmentId);
    });
    this.jobs.handle('notify.quiz-published', async ({ quizId }) => {
      await this.notifications.quizPublished(quizId);
    });
    this.jobs.handle('notify.assignment-returned', async ({ submissionId, returnedAt }) => {
      await this.notifications.assignmentReturned(submissionId, returnedAt);
    });
    this.jobs.handle(
      'notify.live-schedule-changed',
      async ({ liveSessionId, change, changedAt }) => {
        await this.notifications.liveScheduleChanged(liveSessionId, change, changedAt);
      },
    );
    this.jobs.handle('notify.live-starting', async ({ liveSessionId }) => {
      await this.notifications.liveStarting(liveSessionId);
    });
    this.jobs.handle('sweep', async () => {
      await this.notifications.sweep();
    });

    this.events.on('AssignmentPublished', async ({ assignmentId }) => {
      await this.jobs.enqueue('notify.assignment-published', { assignmentId });
    });
    this.events.on('QuizPublished', async ({ quizId }) => {
      await this.jobs.enqueue('notify.quiz-published', { quizId });
    });
    this.events.on('LiveSessionScheduleChanged', async ({ liveSessionId, change, changedAt }) => {
      await this.jobs.enqueue('notify.live-schedule-changed', { liveSessionId, change, changedAt });
    });
    this.events.on('LiveSessionStarted', async ({ liveSessionId }) => {
      await this.jobs.enqueue('notify.live-starting', { liveSessionId });
    });
    this.events.on('AssignmentReturned', async ({ submissionId, returnedAt }) => {
      await this.jobs.enqueue('notify.assignment-returned', { submissionId, returnedAt });
    });
  }
}

/** In-app notifications (Phase 1.11). */
@Module({
  imports: [QuizzesModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationTriggers],
})
export class NotificationsModule {}
