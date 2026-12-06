import { Global, Injectable, Logger, Module } from '@nestjs/common';

/**
 * Domain events (Sprint 10): what happened in one module, for others to react to without
 * depending on its internals (AI-readiness decision 2). Published after the change is committed.
 */
export interface DomainEventMap {
  AssignmentPublished: { assignmentId: string; classId: string; schoolId: string };
  AssignmentReturned: {
    submissionId: string;
    assignmentId: string;
    classId: string;
    schoolId: string;
    studentId: string;
    returnedAt: string;
  };
  QuizPublished: { quizId: string; classId: string; schoolId: string };
  QuizCompleted: {
    attemptId: string;
    quizId: string;
    classId: string;
    schoolId: string;
    studentId: string;
    score: number;
    /** Submitted automatically when time ran out (S9-2). */
    automatic: boolean;
  };
  /**
   * Someone lost access (Sprint 13): removed from one class (`classId`), lost their role in a school
   * (`schoolId`, no class), or was suspended (neither). Live classes disconnect them (INT-10, INT-11).
   */
  AccessRevoked: {
    userId: string;
    schoolId: string | null;
    classId: string | null;
    reason: 'enrollment-removed' | 'role-removed' | 'suspended';
  };
  /** Live classes (Layer 2, Sprint 13). `change` says what happened to the schedule. */
  LiveSessionScheduleChanged: {
    liveSessionId: string;
    classId: string;
    schoolId: string;
    change: 'scheduled' | 'moved' | 'cancelled';
    /** When the change was saved (ISO-8601): one notification per change. */
    changedAt: string;
  };
  LiveSessionStarted: { liveSessionId: string; classId: string; schoolId: string };
  LiveSessionEnded: {
    liveSessionId: string;
    classId: string;
    schoolId: string;
    endReason: 'HOST_ENDED' | 'ROOM_EMPTY';
  };
}

export type DomainEventName = keyof DomainEventMap;
type Listener<K extends DomainEventName> = (payload: DomainEventMap[K]) => Promise<void> | void;

/**
 * In-process event bus. Listeners run after the publisher's change has been saved; a failing
 * listener is logged and never fails the request that published the event.
 */
@Injectable()
export class DomainEvents {
  private readonly logger = new Logger(DomainEvents.name);
  private readonly listeners = new Map<DomainEventName, Set<Listener<DomainEventName>>>();
  private readonly pending = new Set<Promise<void>>();

  on<K extends DomainEventName>(name: K, listener: Listener<K>): () => void {
    const set = this.listeners.get(name) ?? new Set();
    set.add(listener as Listener<DomainEventName>);
    this.listeners.set(name, set);
    return () => set.delete(listener as Listener<DomainEventName>);
  }

  /** Runs the listeners without waiting for them. */
  publish<K extends DomainEventName>(name: K, payload: DomainEventMap[K]): void {
    const run = this.dispatch(name, payload).finally(() => this.pending.delete(run));
    this.pending.add(run);
  }

  /** Waits for listeners still running (automated tests). */
  async settled(): Promise<void> {
    while (this.pending.size > 0) await Promise.all([...this.pending]);
  }

  /** Runs the listeners and waits for them (errors are logged, not thrown). */
  async dispatch<K extends DomainEventName>(name: K, payload: DomainEventMap[K]): Promise<void> {
    for (const listener of this.listeners.get(name) ?? []) {
      try {
        await listener(payload);
      } catch (error) {
        this.logger.error(
          `Listener for ${name} failed`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
  }
}

@Global()
@Module({ providers: [DomainEvents], exports: [DomainEvents] })
export class EventsModule {}
