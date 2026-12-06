import {
  type AuthUser,
  CLASSROOM_CHAT_TOPIC,
  type ClassroomChatEvent,
  type ClassroomMessagesResponse,
  type ClassroomMessageView,
  type LiveViewerRole,
} from '@dhiyora/types';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { LiveMedia } from './live-media.js';
import { LIVE_MESSAGES } from './live-rules.js';
import { LiveSessionsService } from './live-sessions.service.js';
import type { SessionRow } from './live-views.js';

/** The most recent messages a reader receives (oldest first). */
export const CHAT_HISTORY_LIMIT = 500;

/** D3: at most 20 messages a minute per person. */
export const CHAT_RATE_LIMIT = { limit: 20, ttl: 60_000 };

export const CHAT_MESSAGES = {
  notOpen: 'The chat is open only while the class is live.',
  studentsOff: 'The teacher has turned off chat for students.',
  youOff: 'The teacher has turned off chat for you.',
  readOnly: 'School administrators can read the chat but not write in it.',
  teacherOnly: 'Only the class’s teacher can do this.',
  messageNotFound: 'Message not found',
  over: 'This class is over, so its chat settings can’t change.',
} as const;

const MESSAGE_INCLUDE = {
  sender: { select: { name: true } },
} satisfies Prisma.ClassroomMessageInclude;
type MessageRow = Prisma.ClassroomMessageGetPayload<{ include: typeof MESSAGE_INCLUDE }>;

/**
 * Classroom chat (Phase 2.6, Sprint 15, ADR 0018). Every message is saved in PostgreSQL first,
 * then the API sends it into the LiveKit room (D1). Browsers never send chat into the room
 * themselves, and read the history from here after a reload or reconnect (CHAT-02).
 *
 * Access is the session's own (LiveSessionsService.view): the class's teacher, its actively
 * enrolled students and, read-only, school administrators (D2). Anyone else gets "not found".
 */
@Injectable()
export class LiveChatService {
  private readonly logger = new Logger(LiveChatService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: LiveSessionsService,
    private readonly media: LiveMedia,
    private readonly audit: AuditService,
  ) {}

  async list(actor: AuthUser, sessionId: string): Promise<ClassroomMessagesResponse> {
    const { row, viewerRole } = await this.sessions.view(actor, sessionId);
    const restriction = await this.restriction(row, viewerRole, actor.id);
    const rows = await this.prisma.classroomMessage.findMany({
      where: { liveSessionId: row.id, schoolId: row.schoolId },
      include: MESSAGE_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: CHAT_HISTORY_LIMIT,
    });
    return {
      messages: rows.reverse().map((m) => toMessage(m, row)),
      studentChatEnabled: row.studentChatEnabled,
      canSend: sendRefusal(row, viewerRole, restriction) === null,
      canModerate: viewerRole === 'host',
      mutedForYou: restriction !== null,
    };
  }

  /** CHAT-01: saved, then sent to everyone in the room. */
  async send(actor: AuthUser, sessionId: string, body: string): Promise<ClassroomMessageView> {
    const { row, viewerRole } = await this.sessions.view(actor, sessionId);
    const refusal = sendRefusal(row, viewerRole, await this.restriction(row, viewerRole, actor.id));
    if (refusal) {
      throw refusal === CHAT_MESSAGES.notOpen
        ? new ConflictException(refusal)
        : new ForbiddenException(refusal);
    }
    const created = await this.prisma.classroomMessage.create({
      data: { schoolId: row.schoolId, liveSessionId: row.id, senderId: actor.id, body },
      include: MESSAGE_INCLUDE,
    });
    const message = toMessage(created, row);
    await this.push(row, { type: 'message', message });
    return message;
  }

  /** D4: the teacher removes a message; everyone sees "Removed by the teacher". */
  async remove(
    actor: AuthUser,
    sessionId: string,
    messageId: string,
    context: RequestContext,
  ): Promise<void> {
    const row = await this.hosted(actor, sessionId);
    const message = await this.prisma.classroomMessage.findFirst({
      where: { id: messageId, liveSessionId: row.id, schoolId: row.schoolId },
    });
    if (!message) throw new NotFoundException(CHAT_MESSAGES.messageNotFound);
    if (message.deletedAt) return;
    const removed = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.classroomMessage.updateMany({
        where: { id: message.id, deletedAt: null },
        data: { deletedAt: new Date(), deletedById: actor.id },
      });
      if (changed.count === 0) return false;
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId: row.schoolId,
          action: 'live.chat.remove',
          entityType: 'ClassroomMessage',
          entityId: message.id,
          // The text stays in the database for the school; the log names whose message it was.
          before: { liveSessionId: row.id, senderId: message.senderId },
          context,
        },
        tx,
      );
      return true;
    });
    if (removed) await this.push(row, { type: 'removed', messageId: message.id });
  }

  /** D4: the teacher switches student chat off or on for this class. */
  async setStudentChat(
    actor: AuthUser,
    sessionId: string,
    enabled: boolean,
    context: RequestContext,
  ): Promise<boolean> {
    const row = await this.hosted(actor, sessionId);
    if (row.status !== 'SCHEDULED' && row.status !== 'LIVE') {
      throw new ConflictException(CHAT_MESSAGES.over);
    }
    if (row.studentChatEnabled === enabled) return enabled;
    await this.prisma.$transaction(async (tx) => {
      await tx.liveSession.update({
        where: { id: row.id },
        data: { studentChatEnabled: enabled },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId: row.schoolId,
          action: 'live.chat.settings',
          entityType: 'LiveSession',
          entityId: row.id,
          before: { studentChatEnabled: row.studentChatEnabled },
          after: { studentChatEnabled: enabled },
          context,
        },
        tx,
      );
    });
    await this.push(row, { type: 'settings', studentChatEnabled: enabled });
    return enabled;
  }

  /**
   * Sprint 16 (D3, D5): why the teacher stopped this student writing, if they did: chat turned
   * off for them, or removed from the session.
   */
  private async restriction(
    row: SessionRow,
    viewerRole: LiveViewerRole,
    userId: string,
  ): Promise<string | null> {
    if (viewerRole !== 'student') return null;
    const p = await this.prisma.liveSessionParticipant.findUnique({
      where: { liveSessionId_userId: { liveSessionId: row.id, userId } },
      select: { chatAllowed: true, blockedAt: true },
    });
    if (p?.blockedAt) return LIVE_MESSAGES.removed;
    return p && !p.chatAllowed ? CHAT_MESSAGES.youOff : null;
  }

  /** The session, if the reader is its class's teacher; others who can see it are refused. */
  private async hosted(actor: AuthUser, sessionId: string): Promise<SessionRow> {
    const { row, viewerRole } = await this.sessions.view(actor, sessionId);
    if (viewerRole !== 'host') throw new ForbiddenException(CHAT_MESSAGES.teacherOnly);
    return row;
  }

  /**
   * Sends an event into the live room. The message is already saved, so a failure here is logged
   * rather than refused: people who missed it see it when their page reads the history again.
   */
  private async push(row: SessionRow, event: ClassroomChatEvent): Promise<void> {
    if (!this.media.enabled || row.status !== 'LIVE') return;
    try {
      await this.media.sendToRoom(row.roomName, CLASSROOM_CHAT_TOPIC, event);
    } catch (error) {
      this.logger.error(`Could not send chat to ${row.roomName}: ${String(error)}`);
    }
  }
}

/**
 * Why the reader may not write now, or null if they may (D2, D4). `restriction`: what the teacher
 * set for this student alone (Sprint 16).
 */
export function sendRefusal(
  row: Pick<SessionRow, 'status' | 'studentChatEnabled'> & {
    class: { archivedAt: Date | null };
  },
  viewerRole: LiveViewerRole,
  restriction: string | null = null,
): string | null {
  if (viewerRole === 'administer') return CHAT_MESSAGES.readOnly;
  if (row.status !== 'LIVE') return CHAT_MESSAGES.notOpen;
  if (viewerRole === 'host') return null;
  if (row.class.archivedAt) return CHAT_MESSAGES.notOpen;
  if (!row.studentChatEnabled) return CHAT_MESSAGES.studentsOff;
  return restriction;
}

function toMessage(m: MessageRow, row: SessionRow): ClassroomMessageView {
  const removed = m.deletedAt !== null;
  return {
    id: m.id,
    liveSessionId: m.liveSessionId,
    senderId: m.senderId,
    senderName: m.sender.name,
    senderRole: m.senderId === row.host.userId ? 'HOST' : 'STUDENT',
    body: removed ? null : m.body,
    createdAt: m.createdAt.toISOString(),
    removed,
  };
}
