import type { WhiteboardEvent, WhiteboardState } from '@dhiyora/types';
import * as Y from 'yjs';
import { fromBase64, LOCAL_ORIGIN, parts, REMOTE_ORIGIN } from './whiteboard';

/** How the board talks to the API (replaced by stand-ins in unit tests). */
export interface WhiteboardApi {
  /** The whole board, or with `since` only what is missing. */
  load(since?: Uint8Array): Promise<WhiteboardState>;
  /** Sends one batch of changes. Rejects with `{ status }` (0 when the network failed). */
  send(epoch: number, update: Uint8Array): Promise<void>;
}

export interface SyncListener {
  /** The board changed (any change, or a new document after loading again). */
  changed(): void;
  /** The server state (permissions, settings) was read again. */
  state?(state: WhiteboardState): void;
  /** A change was refused for a reason worth telling the person. */
  refused?(message: string): void;
}

/** How often changes are sent while drawing (D1: about ten batches a second). */
export const FLUSH_MS = 100;
/** After a network failure, sending is tried again after this long (doubling, up to 8 s). */
const RETRY_MS = 1000;
/** Waits this long for a missing change to arrive before asking the API for it. */
const CATCH_UP_MS = 400;

/**
 * Keeps one page's copy of the board in step with everyone else's (Sprint 17, D1, WB-02 to WB-05):
 * local changes are collected and sent to the API in batches; checked changes from the room are
 * applied; anything missed is fetched by board position. When the server refuses a change, or the
 * teacher brings back a saved copy, the board is loaded again from the server as a new document.
 */
export class WhiteboardSync {
  doc: Y.Doc;
  undo: Y.UndoManager;
  epoch = 0;
  private queue: Uint8Array[] = [];
  private sending = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private catchUpTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelay = RETRY_MS;
  private loading: Promise<void> | null = null;
  private destroyed = false;

  constructor(
    private readonly api: WhiteboardApi,
    private readonly listener: SyncListener,
  ) {
    ({ doc: this.doc, undo: this.undo } = this.makeDoc());
  }

  /** Loads the board for the first time. */
  start(): Promise<void> {
    return this.reload();
  }

  destroy(): void {
    this.destroyed = true;
    this.clearTimers();
    this.undo.destroy();
    this.doc.destroy();
  }

  /** Waits until queued changes are sent (tests, and before export). */
  async settled(): Promise<void> {
    while (this.queue.length > 0 || this.sending || this.loading) {
      if (this.flushTimer) {
        clearTimeout(this.flushTimer);
        this.flushTimer = null;
        void this.flush();
      }
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  /** An event the API sent into the room. */
  receive(event: WhiteboardEvent): void {
    if (this.destroyed) return;
    switch (event.type) {
      case 'update':
        if (event.epoch !== this.epoch) {
          void this.reload();
          return;
        }
        Y.applyUpdate(this.doc, fromBase64(event.update), REMOTE_ORIGIN);
        // Something it builds on has not arrived (a lost message): ask for what is missing.
        if (this.doc.store.pendingStructs || this.doc.store.pendingDs) this.scheduleCatchUp();
        return;
      case 'fetch':
        if (event.epoch !== this.epoch) void this.reload();
        else void this.catchUp();
        return;
      case 'reset':
        if (event.epoch !== this.epoch) void this.reload();
        return;
      case 'settings':
        return;
    }
  }

  /** After the room reconnects (WB-05): fetch whatever was missed. */
  reconnected(): void {
    void this.catchUp();
  }

  /** Reads what this page is missing, by its board position. */
  async catchUp(): Promise<void> {
    if (this.destroyed) return;
    if (this.loading) return this.loading;
    try {
      const state = await this.api.load(Y.encodeStateVector(this.doc));
      if (this.destroyed) return;
      if (state.epoch !== this.epoch) {
        await this.reload();
        return;
      }
      Y.applyUpdate(this.doc, fromBase64(state.update), REMOTE_ORIGIN);
      this.listener.state?.(state);
    } catch {
      // Tried again on the next event or reconnection.
    }
  }

  /**
   * Loads the whole board as a new document. Unsent changes are dropped: they were refused, or
   * built on a board that no longer exists.
   */
  reload(): Promise<void> {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        const state = await this.api.load();
        if (this.destroyed) return;
        this.clearTimers();
        this.queue = [];
        this.undo.destroy();
        this.doc.destroy();
        ({ doc: this.doc, undo: this.undo } = this.makeDoc());
        this.epoch = state.epoch;
        Y.applyUpdate(this.doc, fromBase64(state.update), REMOTE_ORIGIN);
        this.listener.state?.(state);
        this.listener.changed();
      } finally {
        this.loading = null;
      }
    })();
    return this.loading;
  }

  private makeDoc() {
    const doc = new Y.Doc();
    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE_ORIGIN || doc !== this.doc) return;
      this.queue.push(update);
      this.scheduleFlush();
    });
    doc.on('afterTransaction', () => {
      if (doc === this.doc) this.listener.changed();
    });
    // WB-04: each person undoes only their own changes.
    const undo = new Y.UndoManager(parts(doc).content, {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
    });
    return { doc, undo };
  }

  private scheduleFlush(delay = FLUSH_MS) {
    if (this.flushTimer || this.destroyed) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, delay);
  }

  private scheduleCatchUp() {
    if (this.catchUpTimer) return;
    this.catchUpTimer = setTimeout(() => {
      this.catchUpTimer = null;
      if (this.doc.store.pendingStructs || this.doc.store.pendingDs) void this.catchUp();
    }, CATCH_UP_MS);
  }

  private async flush(): Promise<void> {
    if (this.sending || this.loading || this.queue.length === 0 || this.destroyed) return;
    const batch = this.queue;
    this.queue = [];
    const update = batch.length === 1 ? batch[0]! : Y.mergeUpdates(batch);
    const epoch = this.epoch;
    this.sending = true;
    try {
      await this.api.send(epoch, update);
      this.retryDelay = RETRY_MS;
    } catch (error) {
      const status = (error as { status?: number }).status ?? 0;
      if (status === 0 || status === 429 || status >= 500) {
        // Not refused, just not delivered: send it again (before anything newer).
        this.queue = [update, ...this.queue];
        this.sending = false;
        this.scheduleFlush(this.retryDelay);
        this.retryDelay = Math.min(this.retryDelay * 2, 8000);
        return;
      }
      if (status === 403 || status === 413) {
        this.listener.refused?.((error as Error).message);
      }
      // Refused or out of step: the server's board is the truth.
      this.sending = false;
      await this.reload().catch(() => undefined);
      return;
    } finally {
      this.sending = false;
    }
    if (this.queue.length > 0) this.scheduleFlush();
  }

  private clearTimers() {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    if (this.catchUpTimer) clearTimeout(this.catchUpTimer);
    this.flushTimer = null;
    this.catchUpTimer = null;
  }
}
