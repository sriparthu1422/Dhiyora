import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import {
  type AuthUser,
  type LiveViewerRole,
  WHITEBOARD_TOPIC,
  type WhiteboardEvent,
  type WhiteboardImageView,
  type WhiteboardSnapshotView,
  type WhiteboardState,
} from '@dhiyora/types';
import {
  WHITEBOARD_IMAGE_MAX_BYTES,
  WHITEBOARD_IMAGE_NOT_ALLOWED,
  WHITEBOARD_IMAGE_TOO_LARGE,
  WHITEBOARD_IMAGE_TYPES,
  WHITEBOARD_MAX_BOARD_BYTES,
  WHITEBOARD_MAX_UPDATE_BYTES,
} from '@dhiyora/validation';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
  PayloadTooLargeException,
} from '@nestjs/common';
import * as Y from 'yjs';
import { AuditService } from '../audit/audit.service.js';
import type { RequestContext } from '../auth/auth.types.js';
import { DomainEvents } from '../events/domain-events.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { FileStorage, safeFileName } from '../storage/file-storage.js';
import { checkUploadedFile, type UploadedFileInfo } from '../storage/uploads.js';
import { LiveMedia } from './live-media.js';
import { LIVE_MESSAGES } from './live-rules.js';
import { LiveSessionsService } from './live-sessions.service.js';
import type { SessionRow } from './live-views.js';
import {
  applyChecked,
  BoardChangeRefused,
  buildBoard,
  bytes,
  decodeBase64,
  encodeBase64,
  mergeBoard,
  missingSince,
  writersOf,
} from './whiteboard-check.js';

/** About 10 change batches a second while drawing, with room for retries (S17 plan). */
export const WHITEBOARD_UPDATE_RATE_LIMIT = { limit: 900, ttl: 60_000 };
/** "Save a copy" and "Bring back". */
export const WHITEBOARD_COPY_RATE_LIMIT = { limit: 10, ttl: 60_000 };
/** Saved copies kept per board (the copy made before bringing one back is not counted). */
export const WHITEBOARD_MAX_SNAPSHOTS = 50;
/** Changes kept as separate rows before they are folded into the board's state. */
const FOLD_AFTER_UPDATES = 200;
const FOLD_AFTER_BYTES = 512 * 1024;
/** Room messages carry changes up to this size (base64); larger ones are announced (D1). */
export const WHITEBOARD_INLINE_LIMIT = 12_000;
/** Boards kept in memory by this API instance for checking changes (checked against `seq`). */
const CACHE_SIZE = 16;

export const WHITEBOARD_MESSAGES = {
  notLive: 'The whiteboard can be changed only while the class is live.',
  readOnly: 'School administrators can see the whiteboard but not draw on it.',
  notAllowed: 'The teacher hasn’t let you draw on the whiteboard.',
  teacherOnly: 'Only the class’s teacher can do this.',
  notYours: 'You can change only your own drawings.',
  outOfSync: 'The whiteboard changed. Your page is loading it again.',
  unreadable: 'This whiteboard change could not be read.',
  empty: 'Send a whiteboard change.',
  tooLarge: 'This change is too large for the whiteboard. Try a smaller change.',
  full: 'This whiteboard is full. Clear a page or start a new one.',
  badSince: 'The board position could not be read.',
  snapshotNotFound: 'Saved copy not found',
  tooManySnapshots: `A whiteboard keeps at most ${WHITEBOARD_MAX_SNAPSHOTS} saved copies.`,
  nothingToSave: 'The whiteboard is empty, so there is nothing to save yet.',
  imageNotFound: 'Image not found',
  chooseImage: 'Choose an image to upload',
  over: 'This class is over, so its whiteboard settings can’t change.',
} as const;

interface Loaded {
  doc: Y.Doc;
  epoch: number;
  seq: number;
  /** Saved state plus the change rows not yet folded in. */
  bytes: number;
  pendingRows: number;
  pendingBytes: number;
}

interface BoardRow {
  id: string;
  epoch: number;
  seq: number;
}

/**
 * The live class whiteboard (Phase 2.8, Sprint 17, ADR 0020). The board is a Yjs document. Every
 * change goes through here (D1): it is checked (who may draw, and students only their own
 * drawings, D3 and D4), saved, and then sent into the LiveKit room for everyone else. Pages read
 * the saved board when they open or reconnect (WB-05).
 *
 * Access is the session's own (LiveSessionsService.view): the class's teacher, its actively
 * enrolled students and, read-only, school administrators. Anyone else gets "not found".
 */
@Injectable()
export class WhiteboardService implements OnModuleInit {
  private readonly logger = new Logger(WhiteboardService.name);
  private readonly cache = new Map<string, Loaded>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: LiveSessionsService,
    private readonly media: LiveMedia,
    private readonly storage: FileStorage,
    private readonly audit: AuditService,
    private readonly events: DomainEvents,
  ) {}

  onModuleInit(): void {
    // S17-3: a copy is kept automatically when the class ends.
    this.events.on('LiveSessionEnded', ({ liveSessionId }) => this.saveAtEnd(liveSessionId));
  }

  // ── Reading ──────────────────────────────────────────────────────────

  /** The whole board, or with `since` (a base64 Yjs state vector) only what the reader lacks. */
  async get(actor: AuthUser, sessionId: string, since?: string): Promise<WhiteboardState> {
    const { row, viewerRole } = await this.sessions.view(actor, sessionId);
    let sinceVector: Uint8Array | null = null;
    if (since !== undefined) {
      sinceVector = decodeBase64(since);
      if (!sinceVector) throw new BadRequestException(WHITEBOARD_MESSAGES.badSince);
    }
    const board = await this.prisma.whiteboardDocument.findUnique({
      where: { liveSessionId_schoolId: { liveSessionId: row.id, schoolId: row.schoolId } },
      include: { updates: { orderBy: { seq: 'asc' }, select: { data: true } } },
    });
    const whole = mergeBoard(
      board?.state ?? null,
      (board?.updates ?? []).map((u) => u.data),
    );
    let update = whole;
    if (sinceVector) {
      try {
        update = missingSince(whole, sinceVector);
      } catch {
        throw new BadRequestException(WHITEBOARD_MESSAGES.badSince);
      }
    }
    const refusal = drawRefusal(row, viewerRole, await this.participant(row, viewerRole, actor.id));
    const mine = board
      ? await this.prisma.whiteboardClient.findMany({
          where: { documentId: board.id, userId: actor.id },
          select: { clientId: true },
        })
      : [];
    return {
      epoch: board?.epoch ?? 0,
      update: encodeBase64(update),
      canDraw: refusal === null,
      drawRefusal: refusal,
      canManage: viewerRole === 'host' && row.status === 'LIVE',
      studentsCanDraw: row.studentsCanDraw,
      live: row.status === 'LIVE',
      myClientIds: mine.map((c) => Number(c.clientId)),
    };
  }

  // ── Changes (WB-01 to WB-04) ─────────────────────────────────────────

  /**
   * Checks and saves one change (a Yjs update), then sends it to the room. Refused changes are not
   * saved; the page then loads the board again.
   */
  async applyUpdate(
    actor: AuthUser,
    sessionId: string,
    epoch: number,
    update: Uint8Array,
  ): Promise<void> {
    const { row, viewerRole } = await this.sessions.view(actor, sessionId);
    const refusal = drawRefusal(row, viewerRole, await this.participant(row, viewerRole, actor.id));
    if (refusal) {
      throw refusal === WHITEBOARD_MESSAGES.notLive
        ? new ConflictException(refusal)
        : new ForbiddenException(refusal);
    }
    if (update.length === 0) throw new BadRequestException(WHITEBOARD_MESSAGES.empty);
    if (update.length > WHITEBOARD_MAX_UPDATE_BYTES) {
      throw new PayloadTooLargeException(WHITEBOARD_MESSAGES.tooLarge);
    }
    const writers = refusalOf(() => writersOf(update));

    const boardId = await this.ensureBoard(row);
    let saved: { epoch: number } | null;
    try {
      saved = await this.prisma.$transaction(
        async (tx) => {
          const board = await lockBoard(tx, boardId);
          if (board.epoch !== epoch) throw new ConflictException(WHITEBOARD_MESSAGES.outOfSync);

          // D4: each Yjs client ID belongs to one person; a new one is claimed by its first writer.
          const owners = await tx.whiteboardClient.findMany({
            where: {
              documentId: board.id,
              OR: [{ userId: actor.id }, { clientId: { in: writers.map((w) => BigInt(w)) } }],
            },
            select: { clientId: true, userId: true },
          });
          if (owners.some((o) => o.userId !== actor.id)) {
            throw new ForbiddenException(WHITEBOARD_MESSAGES.notYours);
          }
          const own = new Set([...owners.map((o) => Number(o.clientId)), ...writers]);

          const loaded = await this.load(tx, board);
          if (loaded.bytes + update.length > WHITEBOARD_MAX_BOARD_BYTES) {
            throw new PayloadTooLargeException(WHITEBOARD_MESSAGES.full);
          }
          const change = refusalOf(() =>
            applyChecked(loaded.doc, update, {
              restricted: viewerRole !== 'host',
              isOwn: (client) => own.has(client),
            }),
          );
          if (!change.changed) return null;

          const known = new Set(owners.map((o) => Number(o.clientId)));
          const claimed = writers.filter((w) => !known.has(w));
          if (claimed.length > 0) {
            await tx.whiteboardClient.createMany({
              data: claimed.map((clientId) => ({
                schoolId: row.schoolId,
                documentId: board.id,
                clientId: BigInt(clientId),
                userId: actor.id,
              })),
            });
          }
          const seq = board.seq + 1;
          await tx.whiteboardUpdate.create({
            data: {
              schoolId: row.schoolId,
              documentId: board.id,
              seq,
              data: bytes(update),
              userId: actor.id,
            },
          });
          loaded.pendingRows += 1;
          loaded.pendingBytes += update.length;
          loaded.bytes += update.length;
          if (loaded.pendingRows >= FOLD_AFTER_UPDATES || loaded.pendingBytes >= FOLD_AFTER_BYTES) {
            await this.fold(tx, board.id, loaded, seq);
          } else {
            await tx.whiteboardDocument.update({ where: { id: board.id }, data: { seq } });
          }
          loaded.seq = seq;
          return { epoch: board.epoch };
        },
        { timeout: 15_000 },
      );
    } catch (error) {
      // The board in memory may hold the refused change: it is loaded again next time.
      this.cache.delete(boardId);
      throw error;
    }
    if (!saved) return;
    const encoded = encodeBase64(update);
    await this.push(
      row,
      encoded.length <= WHITEBOARD_INLINE_LIMIT
        ? { type: 'update', epoch: saved.epoch, update: encoded }
        : { type: 'fetch', epoch: saved.epoch },
    );
  }

  // ── Settings (D3) ────────────────────────────────────────────────────

  async setStudentsCanDraw(
    actor: AuthUser,
    sessionId: string,
    enabled: boolean,
    context: RequestContext,
  ): Promise<boolean> {
    const row = await this.hosted(actor, sessionId);
    if (row.status !== 'SCHEDULED' && row.status !== 'LIVE') {
      throw new ConflictException(WHITEBOARD_MESSAGES.over);
    }
    if (row.studentsCanDraw === enabled) return enabled;
    await this.prisma.$transaction(async (tx) => {
      await tx.liveSession.update({ where: { id: row.id }, data: { studentsCanDraw: enabled } });
      await tx.liveSessionEvent.create({
        data: {
          schoolId: row.schoolId,
          liveSessionId: row.id,
          type: 'WHITEBOARD_SETTINGS_CHANGED',
          actorId: actor.id,
          data: { studentsCanDraw: enabled },
        },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          schoolId: row.schoolId,
          action: 'live.whiteboard.settings',
          entityType: 'LiveSession',
          entityId: row.id,
          before: { studentsCanDraw: row.studentsCanDraw },
          after: { studentsCanDraw: enabled },
          context,
        },
        tx,
      );
    });
    await this.push(row, { type: 'settings', studentsCanDraw: enabled });
    return enabled;
  }

  // ── Saved copies (S17-3) ─────────────────────────────────────────────

  async listSnapshots(actor: AuthUser, sessionId: string): Promise<WhiteboardSnapshotView[]> {
    const row = await this.hosted(actor, sessionId);
    // Sizes are read in SQL, so listing copies does not load them.
    const rows = await this.prisma.$queryRaw<SnapshotRow[]>`
      SELECT s."id", s."createdAt", s."createdById", u."name" AS "createdByName",
             octet_length(s."state")::int AS "sizeBytes"
      FROM "WhiteboardSnapshot" s
      JOIN "WhiteboardDocument" d ON d."id" = s."documentId" AND d."schoolId" = s."schoolId"
      LEFT JOIN "User" u ON u."id" = s."createdById"
      WHERE d."liveSessionId" = ${row.id} AND s."schoolId" = ${row.schoolId}
      ORDER BY s."createdAt" DESC, s."id" DESC`;
    return rows.map(toSnapshot);
  }

  /** "Save a copy": the teacher, while the class is live. */
  async saveSnapshot(
    actor: AuthUser,
    sessionId: string,
    context: RequestContext,
  ): Promise<WhiteboardSnapshotView> {
    const row = await this.hosted(actor, sessionId);
    if (row.status !== 'LIVE') throw new ConflictException(WHITEBOARD_MESSAGES.notLive);
    const board = await this.prisma.whiteboardDocument.findUnique({
      where: { liveSessionId_schoolId: { liveSessionId: row.id, schoolId: row.schoolId } },
      select: { id: true, seq: true },
    });
    if (!board || board.seq === 0) {
      throw new ConflictException(WHITEBOARD_MESSAGES.nothingToSave);
    }
    const snapshot = await this.prisma.$transaction(async (tx) => {
      const locked = await lockBoard(tx, board.id);
      const count = await tx.whiteboardSnapshot.count({ where: { documentId: board.id } });
      if (count >= WHITEBOARD_MAX_SNAPSHOTS) {
        throw new ConflictException(WHITEBOARD_MESSAGES.tooManySnapshots);
      }
      const state = Y.encodeStateAsUpdate((await this.load(tx, locked)).doc);
      const created = await tx.whiteboardSnapshot.create({
        data: {
          schoolId: row.schoolId,
          documentId: board.id,
          state: bytes(state),
          createdById: actor.id,
        },
        select: SNAPSHOT_SELECT,
      });
      await this.recordCopy(
        tx,
        actor,
        row,
        'WHITEBOARD_SAVED',
        'live.whiteboard.save',
        {
          snapshotId: created.id,
        },
        context,
      );
      return created;
    });
    return savedSnapshot(snapshot);
  }

  /**
   * "Bring back" a saved copy: the board becomes that copy for everyone. The board as it was is
   * saved as a copy first, so this can be undone. Pages load the board again (new epoch).
   */
  async restore(
    actor: AuthUser,
    sessionId: string,
    snapshotId: string,
    context: RequestContext,
  ): Promise<void> {
    const row = await this.hosted(actor, sessionId);
    if (row.status !== 'LIVE') throw new ConflictException(WHITEBOARD_MESSAGES.notLive);
    const snapshot = await this.prisma.whiteboardSnapshot.findFirst({
      where: { id: snapshotId, schoolId: row.schoolId, document: { liveSessionId: row.id } },
      select: { id: true, documentId: true, state: true },
    });
    if (!snapshot) throw new NotFoundException(WHITEBOARD_MESSAGES.snapshotNotFound);
    let epoch: number;
    try {
      epoch = await this.prisma.$transaction(
        async (tx) => {
          const board = await lockBoard(tx, snapshot.documentId);
          const current = Y.encodeStateAsUpdate((await this.load(tx, board)).doc);
          await tx.whiteboardSnapshot.create({
            data: {
              schoolId: row.schoolId,
              documentId: board.id,
              state: bytes(current),
              createdById: actor.id,
            },
          });
          await tx.whiteboardUpdate.deleteMany({ where: { documentId: board.id } });
          const next = await tx.whiteboardDocument.update({
            where: { id: board.id },
            data: { state: snapshot.state, epoch: { increment: 1 }, seq: { increment: 1 } },
            select: { epoch: true },
          });
          await this.recordCopy(
            tx,
            actor,
            row,
            'WHITEBOARD_RESTORED',
            'live.whiteboard.restore',
            {
              snapshotId: snapshot.id,
            },
            context,
          );
          return next.epoch;
        },
        { timeout: 15_000 },
      );
    } finally {
      this.cache.delete(snapshot.documentId);
    }
    await this.push(row, { type: 'reset', epoch });
  }

  // ── Images (D7) ──────────────────────────────────────────────────────

  async uploadImage(
    actor: AuthUser,
    sessionId: string,
    file: UploadedFileInfo | undefined,
  ): Promise<WhiteboardImageView> {
    const row = await this.hosted(actor, sessionId);
    if (row.status !== 'LIVE') throw new ConflictException(WHITEBOARD_MESSAGES.notLive);
    if (!file) throw new BadRequestException(WHITEBOARD_MESSAGES.chooseImage);
    const originalName = safeFileName(file.originalname);
    const type = await checkUploadedFile(file, originalName, IMAGE_RULES);
    const storageKey = `schools/${row.schoolId}/classes/${row.classId}/whiteboards/${row.id}/${randomUUID()}`;
    await this.storage.save(storageKey, file.path, type.mimeType);
    try {
      const created = await this.prisma.file.create({
        data: {
          schoolId: row.schoolId,
          ownerId: actor.id,
          classId: row.classId,
          purpose: 'WHITEBOARD_IMAGE',
          visibility: 'CLASS',
          storageKey,
          originalName,
          mimeType: type.mimeType,
          sizeBytes: file.size,
          downloadable: false,
        },
        select: { id: true },
      });
      return { fileId: created.id, url: imageUrl(row.id, created.id) };
    } catch (error) {
      await this.storage.delete(storageKey).catch(() => undefined);
      throw error;
    }
  }

  /** An image on this class's boards, for anyone who can see the session. */
  async openImage(
    actor: AuthUser,
    sessionId: string,
    fileId: string,
  ): Promise<{ stream: Readable; mimeType: string; sizeBytes: number }> {
    const { row } = await this.sessions.view(actor, sessionId);
    const file = await this.prisma.file.findFirst({
      where: {
        id: fileId,
        schoolId: row.schoolId,
        classId: row.classId,
        purpose: 'WHITEBOARD_IMAGE',
        deletedAt: null,
      },
      select: { storageKey: true, mimeType: true, sizeBytes: true },
    });
    if (!file) throw new NotFoundException(WHITEBOARD_MESSAGES.imageNotFound);
    try {
      return {
        stream: await this.storage.read(file.storageKey),
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
      };
    } catch {
      throw new NotFoundException(WHITEBOARD_MESSAGES.imageNotFound);
    }
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  /** S17-3: when the class ends, changes are folded in and a copy is kept. */
  private async saveAtEnd(liveSessionId: string): Promise<void> {
    const board = await this.prisma.whiteboardDocument.findFirst({
      where: { liveSessionId },
      select: { id: true, schoolId: true, seq: true },
    });
    if (!board || board.seq === 0) return;
    await this.prisma.$transaction(
      async (tx) => {
        const locked = await lockBoard(tx, board.id);
        const loaded = await this.load(tx, locked);
        const state = Y.encodeStateAsUpdate(loaded.doc);
        await tx.whiteboardSnapshot.create({
          data: {
            schoolId: board.schoolId,
            documentId: board.id,
            state: bytes(state),
            createdById: null,
          },
        });
        await this.fold(tx, board.id, loaded, locked.seq);
        await tx.liveSessionEvent.create({
          data: {
            schoolId: board.schoolId,
            liveSessionId,
            type: 'WHITEBOARD_SAVED',
            data: { automatic: true },
          },
        });
      },
      { timeout: 30_000 },
    );
    this.cache.delete(board.id);
  }

  /** The board row's ID, created on the first change (one per session). */
  private async ensureBoard(row: SessionRow): Promise<string> {
    const where = { liveSessionId_schoolId: { liveSessionId: row.id, schoolId: row.schoolId } };
    const found = await this.prisma.whiteboardDocument.findUnique({ where, select: { id: true } });
    if (found) return found.id;
    try {
      const created = await this.prisma.whiteboardDocument.create({
        data: { schoolId: row.schoolId, liveSessionId: row.id, title: row.title },
        select: { id: true },
      });
      return created.id;
    } catch (error) {
      // Two first changes at once: the other one created it.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return (await this.prisma.whiteboardDocument.findUniqueOrThrow({ where })).id;
      }
      throw error;
    }
  }

  /**
   * The board in memory, as saved (state plus change rows). Reused while nothing else changed it
   * (same epoch and seq, read under the row lock); otherwise built again from the database.
   */
  private async load(tx: Prisma.TransactionClient, board: BoardRow): Promise<Loaded> {
    const cached = this.cache.get(board.id);
    if (cached && cached.epoch === board.epoch && cached.seq === board.seq) {
      this.cache.delete(board.id); // most recently used last
      this.cache.set(board.id, cached);
      return cached;
    }
    // Two plain queries, one after the other, on the transaction's connection.
    const saved = await tx.whiteboardDocument.findUniqueOrThrow({
      where: { id: board.id },
      select: { state: true },
    });
    const rows = await tx.whiteboardUpdate.findMany({
      where: { documentId: board.id },
      orderBy: { seq: 'asc' },
      select: { data: true },
    });
    const updates = rows.map((u) => u.data);
    const pendingBytes = updates.reduce((sum, u) => sum + u.length, 0);
    const loaded: Loaded = {
      doc: buildBoard(saved.state, updates),
      epoch: board.epoch,
      seq: board.seq,
      bytes: (saved.state?.length ?? 0) + pendingBytes,
      pendingRows: updates.length,
      pendingBytes,
    };
    this.cache.set(board.id, loaded);
    while (this.cache.size > CACHE_SIZE) {
      this.cache.delete(this.cache.keys().next().value!);
    }
    return loaded;
  }

  /** Folds the change rows into the board's state (deleted content is dropped). */
  private async fold(
    tx: Prisma.TransactionClient,
    boardId: string,
    loaded: Loaded,
    seq: number,
  ): Promise<void> {
    const state = Y.encodeStateAsUpdate(loaded.doc);
    await tx.whiteboardDocument.update({
      where: { id: boardId },
      data: { state: bytes(state), seq },
    });
    await tx.whiteboardUpdate.deleteMany({ where: { documentId: boardId } });
    loaded.bytes = state.length;
    loaded.pendingRows = 0;
    loaded.pendingBytes = 0;
  }

  private async participant(row: SessionRow, viewerRole: LiveViewerRole, userId: string) {
    if (viewerRole !== 'student') return null;
    return this.prisma.liveSessionParticipant.findUnique({
      where: { liveSessionId_userId: { liveSessionId: row.id, userId } },
      select: { whiteboardAllowed: true, blockedAt: true },
    });
  }

  private async hosted(actor: AuthUser, sessionId: string): Promise<SessionRow> {
    const { row, viewerRole } = await this.sessions.view(actor, sessionId);
    if (viewerRole !== 'host') throw new ForbiddenException(WHITEBOARD_MESSAGES.teacherOnly);
    return row;
  }

  private async recordCopy(
    tx: Prisma.TransactionClient,
    actor: AuthUser,
    row: SessionRow,
    type: 'WHITEBOARD_SAVED' | 'WHITEBOARD_RESTORED',
    action: string,
    data: { snapshotId: string },
    context: RequestContext,
  ): Promise<void> {
    await tx.liveSessionEvent.create({
      data: { schoolId: row.schoolId, liveSessionId: row.id, type, actorId: actor.id, data },
    });
    await this.audit.record(
      {
        actorId: actor.id,
        schoolId: row.schoolId,
        action,
        entityType: 'LiveSession',
        entityId: row.id,
        after: data,
        context,
      },
      tx,
    );
  }

  /** Saved already, so a failure here is logged: pages read the saved board when they reconnect. */
  private async push(row: SessionRow, event: WhiteboardEvent): Promise<void> {
    if (!this.media.enabled || row.status !== 'LIVE') return;
    try {
      await this.media.sendToRoom(row.roomName, WHITEBOARD_TOPIC, event);
    } catch (error) {
      this.logger.error(`Could not send whiteboard change to ${row.roomName}: ${String(error)}`);
    }
  }
}

/** Why the reader may not draw now, or null if they may (D3). */
export function drawRefusal(
  row: Pick<SessionRow, 'status' | 'studentsCanDraw'> & { class: { archivedAt: Date | null } },
  viewerRole: LiveViewerRole,
  participant: { whiteboardAllowed: boolean; blockedAt: Date | null } | null,
): string | null {
  if (viewerRole === 'administer') return WHITEBOARD_MESSAGES.readOnly;
  if (row.status !== 'LIVE') return WHITEBOARD_MESSAGES.notLive;
  if (viewerRole === 'host') return null;
  if (row.class.archivedAt) return WHITEBOARD_MESSAGES.notLive;
  if (participant?.blockedAt) return LIVE_MESSAGES.removed;
  if (row.studentsCanDraw || participant?.whiteboardAllowed) return null;
  return WHITEBOARD_MESSAGES.notAllowed;
}

/** Runs a check and turns a refusal into the matching HTTP error. */
function refusalOf<T>(check: () => T): T {
  try {
    return check();
  } catch (error) {
    if (!(error instanceof BoardChangeRefused)) throw error;
    switch (error.reason) {
      case 'unreadable':
        throw new BadRequestException(WHITEBOARD_MESSAGES.unreadable);
      case 'out-of-sync':
        throw new ConflictException(WHITEBOARD_MESSAGES.outOfSync);
      case 'not-yours':
        throw new ForbiddenException(WHITEBOARD_MESSAGES.notYours);
      case 'teacher-only':
        throw new ForbiddenException(WHITEBOARD_MESSAGES.teacherOnly);
    }
  }
}

async function lockBoard(tx: Prisma.TransactionClient, id: string): Promise<BoardRow> {
  const rows = await tx.$queryRaw<BoardRow[]>`
    SELECT "id", "epoch", "seq" FROM "WhiteboardDocument" WHERE "id" = ${id} FOR UPDATE`;
  if (!rows[0]) throw new NotFoundException(LIVE_MESSAGES.notFound);
  return rows[0];
}

const IMAGE_RULES = {
  typeForName: (fileName: string) => {
    const dot = fileName.lastIndexOf('.');
    const ext = dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : '';
    const found = WHITEBOARD_IMAGE_TYPES.find((t) =>
      (t.extensions as readonly string[]).includes(ext),
    );
    return found
      ? {
          extensions: found.extensions,
          mimeType: found.mimeType,
          kind: 'image' as const,
          maxBytes: WHITEBOARD_IMAGE_MAX_BYTES,
          viewable: true,
        }
      : undefined;
  },
  notAllowed: WHITEBOARD_IMAGE_NOT_ALLOWED,
  tooLarge: () => WHITEBOARD_IMAGE_TOO_LARGE,
};

export function imageUrl(sessionId: string, fileId: string): string {
  return `/api/live-sessions/${sessionId}/whiteboard/images/${fileId}`;
}

interface SnapshotRow {
  id: string;
  createdAt: Date;
  createdById: string | null;
  createdByName: string | null;
  sizeBytes: number;
}

const SNAPSHOT_SELECT = {
  id: true,
  createdAt: true,
  createdById: true,
  state: true,
  createdBy: { select: { name: true } },
} satisfies Prisma.WhiteboardSnapshotSelect;

function toSnapshot(s: SnapshotRow): WhiteboardSnapshotView {
  return {
    id: s.id,
    createdAt: s.createdAt.toISOString(),
    createdByName: s.createdByName,
    automatic: s.createdById === null,
    sizeBytes: s.sizeBytes,
  };
}

function savedSnapshot(
  s: Prisma.WhiteboardSnapshotGetPayload<{ select: typeof SNAPSHOT_SELECT }>,
): WhiteboardSnapshotView {
  return toSnapshot({
    id: s.id,
    createdAt: s.createdAt,
    createdById: s.createdById,
    createdByName: s.createdBy?.name ?? null,
    sizeBytes: s.state.length,
  });
}
