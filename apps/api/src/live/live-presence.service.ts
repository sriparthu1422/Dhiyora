import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { DomainEvents, type DomainEventMap } from '../events/domain-events.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { LiveControlsService } from './live-controls.service.js';
import { LiveMedia, type MediaEvent } from './live-media.js';
import { secondsBetween } from './live-rules.js';
import { LiveSessionsService } from './live-sessions.service.js';

/**
 * Presence in live classes (S13-5): LiveKit's signed webhook says who joined and left and when a
 * room closed; the API keeps the participant records (time in the room, number of joins) that
 * live attendance will use (INT-09, Sprint 20). Also disconnects people who lose access while a
 * class is live (INT-10, INT-11).
 */
@Injectable()
export class LivePresenceService implements OnModuleInit {
  private readonly logger = new Logger(LivePresenceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly media: LiveMedia,
    private readonly sessions: LiveSessionsService,
    private readonly events: DomainEvents,
    private readonly controls: LiveControlsService,
  ) {}

  onModuleInit(): void {
    this.events.on('AccessRevoked', (event) => this.disconnect(event));
  }

  /** Records one webhook event. A resent event (same ID) is recorded once. */
  async handle(event: MediaEvent): Promise<void> {
    if (event.kind === 'other' || !event.roomName) return;
    const session = await this.prisma.liveSession.findUnique({
      where: { roomName: event.roomName },
      include: { host: { select: { userId: true } } },
    });
    if (!session) return; // not one of ours (or already deleted)
    if (await this.seen(event.id)) return;

    try {
      if (event.kind === 'room_finished') {
        if (session.status === 'LIVE') {
          await this.sessions.markEnded(session, 'ROOM_EMPTY', event.at, { externalId: event.id });
        }
        return;
      }
      if (!event.participant) return;
      const { identity, sid } = event.participant;
      const user = await this.prisma.user.findUnique({ where: { id: identity } });
      if (!user) return; // passes are only issued to Dhiyora users
      if (event.kind === 'participant_joined') {
        const refusal = await this.refusal(session, user);
        if (refusal) {
          await this.refuse(session, user.id, event, refusal);
          return;
        }
        await this.joined(session, user.id, sid, event);
        if (session.status === 'LIVE') await this.controls.afterJoin(session, user.id);
      } else {
        const current = await this.left(session, user.id, sid, event);
        // D4: a raised hand goes down when the student leaves (not when an old tab closes).
        if (current) await this.controls.lowerOnLeave(session, user.id);
      }
    } catch (error) {
      if (isDuplicate(error)) return; // the same event arrived twice at once
      throw error;
    }
  }

  private async joined(
    session: { id: string; schoolId: string; host: { userId: string } },
    userId: string,
    sid: string,
    event: MediaEvent,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.liveSessionParticipant.findUnique({
        where: { liveSessionId_userId: { liveSessionId: session.id, userId } },
      });
      if (!existing) {
        await tx.liveSessionParticipant.create({
          data: {
            schoolId: session.schoolId,
            liveSessionId: session.id,
            userId,
            role: userId === session.host.userId ? 'HOST' : 'STUDENT',
            firstJoinedAt: event.at,
            activeSid: sid,
            activeSince: event.at,
            joinCount: 1,
          },
        });
      } else {
        // A new connection (e.g. a second tab) replaces the earlier one: count the time so far.
        const carried =
          existing.activeSince !== null ? secondsBetween(existing.activeSince, event.at) : 0;
        await tx.liveSessionParticipant.update({
          where: { id: existing.id },
          data: {
            firstJoinedAt: existing.firstJoinedAt ?? event.at,
            activeSid: sid,
            activeSince: event.at,
            totalSeconds: existing.totalSeconds + carried,
            joinCount: existing.joinCount + 1,
          },
        });
      }
      await tx.liveSessionEvent.create({
        data: {
          schoolId: session.schoolId,
          liveSessionId: session.id,
          type: 'PARTICIPANT_JOINED',
          actorId: userId,
          externalId: event.id || null,
          data: { sid },
        },
      });
    });
  }

  /** Records a leave; true if it was the person's current connection. */
  private async left(
    session: { id: string; schoolId: string },
    userId: string,
    sid: string,
    event: MediaEvent,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.liveSessionParticipant.findUnique({
        where: { liveSessionId_userId: { liveSessionId: session.id, userId } },
      });
      // Only the connection that is current: a replaced connection leaving changes nothing.
      const current = !!p && p.activeSid === sid && !!p.activeSince;
      if (p && current && p.activeSince) {
        await tx.liveSessionParticipant.update({
          where: { id: p.id },
          data: {
            totalSeconds: p.totalSeconds + secondsBetween(p.activeSince, event.at),
            activeSid: null,
            activeSince: null,
            lastLeftAt: event.at,
          },
        });
      }
      await tx.liveSessionEvent.create({
        data: {
          schoolId: session.schoolId,
          liveSessionId: session.id,
          type: 'PARTICIPANT_LEFT',
          actorId: userId,
          externalId: event.id || null,
          data: { sid },
        },
      });
      return current;
    });
  }

  /** INT-10, INT-11: disconnects the person from live sessions they no longer have access to. */
  private async disconnect(event: DomainEventMap['AccessRevoked']): Promise<void> {
    if (!this.media.enabled) return;
    const sessions = await this.prisma.liveSession.findMany({
      where: {
        status: 'LIVE',
        ...(event.classId && { classId: event.classId }),
        ...(event.schoolId && { schoolId: event.schoolId }),
      },
      select: { id: true, schoolId: true, roomName: true },
    });
    for (const session of sessions) {
      try {
        await this.media.removeParticipant(session.roomName, event.userId);
      } catch (error) {
        this.logger.error(
          `Could not remove a participant from ${session.roomName}: ${String(error)}`,
        );
      }
      await this.prisma.$transaction(async (tx) => {
        const changed = await tx.liveSessionParticipant.updateMany({
          where: { liveSessionId: session.id, userId: event.userId, removedAt: null },
          data: { removedAt: new Date() },
        });
        if (changed.count === 0) return; // never joined this one
        await tx.liveSessionEvent.create({
          data: {
            schoolId: session.schoolId,
            liveSessionId: session.id,
            type: 'PARTICIPANT_REMOVED',
            actorId: event.userId,
            data: { reason: event.reason },
          },
        });
      });
    }
  }

  /**
   * A pass is checked when it is issued, but stays usable for up to 10 minutes, and LiveKit keeps
   * renewing it for a connected person. So every join is checked again: someone suspended, or a
   * student no longer enrolled, is taken out of the room as soon as LiveKit reports them.
   */
  private async refusal(
    session: { id: string; classId: string; host: { userId: string } },
    user: { id: string; status: string },
  ): Promise<'NO_ACCESS' | 'BLOCKED' | null> {
    if (user.status !== 'ACTIVE') return 'NO_ACCESS';
    if (user.id === session.host.userId) return null;
    const enrolled = await this.prisma.enrollment.count({
      where: { classId: session.classId, status: 'ACTIVE', student: { userId: user.id } },
    });
    if (enrolled === 0) return 'NO_ACCESS';
    // Sprint 16, D3: removed by the teacher (a pass issued before the removal still connects).
    const blocked = await this.prisma.liveSessionParticipant.count({
      where: { liveSessionId: session.id, userId: user.id, blockedAt: { not: null } },
    });
    return blocked > 0 ? 'BLOCKED' : null;
  }

  private async refuse(
    session: { id: string; schoolId: string; roomName: string },
    userId: string,
    event: MediaEvent,
    reason: 'NO_ACCESS' | 'BLOCKED',
  ): Promise<void> {
    try {
      await this.media.removeParticipant(session.roomName, userId);
    } catch (error) {
      this.logger.error(
        `Could not remove a participant from ${session.roomName}: ${String(error)}`,
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.liveSessionParticipant.updateMany({
        where: { liveSessionId: session.id, userId, removedAt: null },
        data: { removedAt: new Date(), activeSid: null, activeSince: null },
      });
      await tx.liveSessionEvent.create({
        data: {
          schoolId: session.schoolId,
          liveSessionId: session.id,
          type: 'PARTICIPANT_REMOVED',
          actorId: userId,
          externalId: event.id || null,
          data: { reason },
        },
      });
    });
  }

  private async seen(externalId: string): Promise<boolean> {
    if (!externalId) return false;
    return (await this.prisma.liveSessionEvent.count({ where: { externalId } })) > 0;
  }
}

function isDuplicate(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
