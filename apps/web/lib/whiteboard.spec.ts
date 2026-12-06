import type { WhiteboardState } from '@dhiyora/types';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addItem,
  addPage,
  boardSummary,
  clearPage,
  currentPage,
  deleteItems,
  exportName,
  extendStroke,
  fromBase64,
  goToPage,
  isOpen,
  itemsOn,
  mayChange,
  pageIds,
  parseWhiteboardEvent,
  setOpen,
  studentMayDraw,
  toBase64,
  updateItem,
} from './whiteboard';
import { type WhiteboardApi, WhiteboardSync } from './whiteboard-sync';

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const pen = { type: 'pen' as const, x: 0, y: 0, points: [1, 2, 3, 4], color: '#111827', size: 3 };

describe('board document', () => {
  it('makes the first page when the teacher shows the board, and follows the teacher’s page', () => {
    const doc = new Y.Doc();
    expect(isOpen(doc)).toBe(false);
    expect(currentPage(doc)).toBeNull();
    setOpen(doc, true);
    expect(isOpen(doc)).toBe(true);
    const [first] = pageIds(doc);
    expect(currentPage(doc)).toBe(first);
    const second = addPage(doc);
    expect(pageIds(doc)).toEqual([first, second]);
    expect(currentPage(doc)).toBe(second);
    goToPage(doc, first!);
    expect(currentPage(doc)).toBe(first);
    // Showing it again does not add another page.
    setOpen(doc, false);
    setOpen(doc, true);
    expect(pageIds(doc)).toHaveLength(2);
  });

  it('adds, extends, moves and erases drawings', () => {
    const doc = new Y.Doc();
    setOpen(doc, true);
    const page = currentPage(doc)!;
    const id = addItem(doc, page, pen)!;
    extendStroke(doc, page, id, [5, 6]);
    updateItem(doc, page, id, { x: 40, y: 50 });
    const rect = addItem(doc, page, {
      type: 'rect',
      x: 1,
      y: 2,
      w: 30,
      h: 40,
      color: '#dc2626',
      size: 6,
    })!;
    updateItem(doc, page, rect, { w: 60 });
    expect(itemsOn(doc, page)).toEqual([
      expect.objectContaining({ id, type: 'pen', x: 40, y: 50, points: [1, 2, 3, 4, 5, 6] }),
      expect.objectContaining({ id: rect, type: 'rect', w: 60, h: 40, color: '#dc2626' }),
    ]);
    deleteItems(doc, page, [id]);
    expect(itemsOn(doc, page).map((i) => i.id)).toEqual([rect]);
  });

  it('clears only what the reader may erase', () => {
    const doc = new Y.Doc();
    setOpen(doc, true);
    const page = currentPage(doc)!;
    const keep = addItem(doc, page, { ...pen, color: '#4f46e5' })!;
    addItem(doc, page, pen);
    expect(clearPage(doc, page, (i) => i.color === '#111827')).toBe(1);
    expect(itemsOn(doc, page).map((i) => i.id)).toEqual([keep]);
  });

  it('skips malformed drawings written by someone else', () => {
    const doc = new Y.Doc();
    setOpen(doc, true);
    const page = currentPage(doc)!;
    doc
      .getMap<Y.Array<Y.Map<unknown>>>('content')
      .get(page)!
      .push([new Y.Map<unknown>([['type', 'script']])]);
    addItem(doc, page, {
      type: 'text',
      x: 0,
      y: 0,
      color: '#111827',
      size: 28,
      text: 'x'.repeat(900),
    });
    const items = itemsOn(doc, page);
    expect(items).toHaveLength(1);
    expect(items[0]!.text).toHaveLength(500);
  });

  it('summarises the page for screen readers', () => {
    const doc = new Y.Doc();
    expect(boardSummary(doc, null)).toBe('The whiteboard is empty.');
    setOpen(doc, true);
    const page = currentPage(doc)!;
    expect(boardSummary(doc, page)).toBe('Page 1 of 1, 0 items.');
    addItem(doc, page, pen);
    addItem(doc, page, pen);
    addItem(doc, page, { type: 'text', x: 0, y: 0, color: '#111827', size: 28, text: 'Hello' });
    addPage(doc);
    expect(boardSummary(doc, page)).toBe('Page 1 of 2, 3 items: 2 drawings, 1 text. Text: Hello.');
  });
});

describe('permissions on the page', () => {
  it('lets a student change only their own drawings, the teacher any', () => {
    const item = { client: 7 } as Parameters<typeof mayChange>[1];
    expect(mayChange({ manage: true, draw: true, own: new Set() }, item)).toBe(true);
    expect(mayChange({ manage: false, draw: true, own: new Set([7]) }, item)).toBe(true);
    expect(mayChange({ manage: false, draw: true, own: new Set([8]) }, item)).toBe(false);
    expect(mayChange({ manage: false, draw: false, own: new Set([7]) }, item)).toBe(false);
  });

  it('lets a student draw only when allowed and live (D3)', () => {
    const me = { whiteboardAllowed: false, blocked: false };
    expect(studentMayDraw(true, false, me)).toBe(false);
    expect(studentMayDraw(true, true, me)).toBe(true);
    expect(studentMayDraw(true, false, { ...me, whiteboardAllowed: true })).toBe(true);
    expect(studentMayDraw(false, true, me)).toBe(false);
    expect(studentMayDraw(true, true, { ...me, blocked: true })).toBe(false);
  });
});

describe('room events and transport', () => {
  it('reads only the event shapes the API sends', () => {
    expect(parseWhiteboardEvent(encode({ type: 'update', epoch: 0, update: 'AAA=' }))).toEqual({
      type: 'update',
      epoch: 0,
      update: 'AAA=',
    });
    expect(parseWhiteboardEvent(encode({ type: 'reset', epoch: 2 }))).toEqual({
      type: 'reset',
      epoch: 2,
    });
    expect(parseWhiteboardEvent(encode({ type: 'settings', studentsCanDraw: true }))).toEqual({
      type: 'settings',
      studentsCanDraw: true,
    });
    for (const bad of [
      { type: 'update', epoch: -1, update: 'AAA=' },
      { type: 'update', epoch: 0 },
      { type: 'fetch', epoch: 1.5 },
      { type: 'settings', studentsCanDraw: 'yes' },
      { type: 'other' },
    ]) {
      expect(parseWhiteboardEvent(encode(bad))).toBeNull();
    }
    expect(parseWhiteboardEvent(new TextEncoder().encode('{nope'))).toBeNull();
  });

  it('round-trips base64 for large updates', () => {
    const bytes = new Uint8Array(100_000).map((_, i) => i % 256);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });

  it('names exported pages safely', () => {
    expect(exportName('Algebra: review / “week 2”', 3)).toBe('Algebra-review-week-2-page-3.png');
    expect(exportName('***', 1)).toBe('whiteboard-page-1.png');
  });
});

/** A stand-in for the API and the room: saves changes and relays them to every page. */
class FakeServer {
  doc = new Y.Doc();
  epoch = 0;
  pages: WhiteboardSync[] = [];
  refuseNext: number | null = null;
  failNext = false;
  sent = 0;

  state(since?: Uint8Array): WhiteboardState {
    return {
      epoch: this.epoch,
      update: toBase64(Y.encodeStateAsUpdate(this.doc, since)),
      canDraw: true,
      drawRefusal: null,
      canManage: true,
      studentsCanDraw: false,
      live: true,
      myClientIds: [],
    };
  }

  api(): WhiteboardApi {
    return {
      load: (since) => Promise.resolve(this.state(since)),
      send: (epoch, update) => {
        this.sent += 1;
        if (this.failNext) {
          this.failNext = false;
          return Promise.reject(Object.assign(new Error('offline'), { status: 0 }));
        }
        if (this.refuseNext) {
          const status = this.refuseNext;
          this.refuseNext = null;
          return Promise.reject(Object.assign(new Error('No'), { status }));
        }
        if (epoch !== this.epoch) {
          return Promise.reject(Object.assign(new Error('Old'), { status: 409 }));
        }
        Y.applyUpdate(this.doc, update);
        for (const page of this.pages) {
          page.receive({ type: 'update', epoch: this.epoch, update: toBase64(update) });
        }
        return Promise.resolve();
      },
    };
  }

  async page(): Promise<WhiteboardSync> {
    const sync = new WhiteboardSync(this.api(), { changed: () => undefined });
    await sync.start();
    this.pages.push(sync);
    return sync;
  }
}

describe('WhiteboardSync (D1, WB-02 to WB-05)', () => {
  const opened: WhiteboardSync[] = [];
  afterEach(() => {
    for (const s of opened.splice(0)) s.destroy();
  });
  const open = async (server: FakeServer) => {
    const s = await server.page();
    opened.push(s);
    return s;
  };

  it('sends changes in batches and shows them on other pages (WB-02, WB-03)', async () => {
    const server = new FakeServer();
    const teacher = await open(server);
    const student = await open(server);
    setOpen(teacher.doc, true);
    const page = currentPage(teacher.doc)!;
    await teacher.settled();
    const id = addItem(teacher.doc, page, pen)!;
    for (let i = 0; i < 20; i++) extendStroke(teacher.doc, page, id, [i, i]);
    addItem(student.doc, page, pen);
    await Promise.all([teacher.settled(), student.settled()]);
    expect(server.sent).toBeLessThan(10); // batched, not one request per point
    expect(itemsOn(student.doc, page)).toHaveLength(2);
    expect(itemsOn(teacher.doc, page)).toHaveLength(2);
    // Concurrent items are ordered by Yjs client IDs (random), so find the teacher's by its ID.
    expect(itemsOn(student.doc, page).find((item) => item.id === id)!.points).toHaveLength(44);
  });

  it('undoes and redoes only the page’s own changes (WB-04)', async () => {
    const server = new FakeServer();
    const teacher = await open(server);
    const student = await open(server);
    setOpen(teacher.doc, true);
    const page = currentPage(teacher.doc)!;
    await teacher.settled();
    addItem(student.doc, page, pen);
    await student.settled();
    addItem(teacher.doc, page, pen);
    await teacher.settled();
    teacher.undo.undo();
    await teacher.settled();
    expect(itemsOn(student.doc, page)).toHaveLength(1);
    expect(itemsOn(student.doc, page)[0]!.client).toBe(student.doc.clientID);
    teacher.undo.redo();
    await teacher.settled();
    expect(itemsOn(student.doc, page)).toHaveLength(2);
    // Undo does not take the page away.
    teacher.undo.undo();
    teacher.undo.undo();
    expect(pageIds(teacher.doc)).toEqual([page]);
  });

  it('sends again after a network failure, and reloads after a refusal', async () => {
    const server = new FakeServer();
    const teacher = await open(server);
    setOpen(teacher.doc, true);
    const page = currentPage(teacher.doc)!;
    await teacher.settled();
    server.failNext = true;
    addItem(teacher.doc, page, pen);
    await teacher.settled();
    expect(itemsOn(server.doc, page)).toHaveLength(1);

    let refused = '';
    const student = new WhiteboardSync(server.api(), {
      changed: () => undefined,
      refused: (m) => (refused = m),
    });
    opened.push(student);
    await student.start();
    const before = student.doc;
    server.refuseNext = 403;
    addItem(student.doc, page, pen);
    await student.settled();
    expect(refused).toBe('No');
    expect(student.doc).not.toBe(before); // loaded again: the refused drawing is gone
    expect(itemsOn(student.doc, page)).toHaveLength(1);
  });

  it('catches up after missing changes and reloads after a reset (WB-05)', async () => {
    const server = new FakeServer();
    const teacher = await open(server);
    setOpen(teacher.doc, true);
    const page = currentPage(teacher.doc)!;
    await teacher.settled();
    // A page that misses messages while its connection is down.
    const late = await open(server);
    server.pages = server.pages.filter((p) => p !== late);
    addItem(teacher.doc, page, pen);
    addItem(teacher.doc, page, pen);
    await teacher.settled();
    expect(itemsOn(late.doc, page)).toHaveLength(0);
    late.reconnected();
    await late.catchUp();
    expect(itemsOn(late.doc, page)).toHaveLength(2);

    // The teacher brings back an empty copy: pages on the old epoch load again.
    server.doc = new Y.Doc();
    server.epoch = 1;
    late.receive({ type: 'reset', epoch: 1 });
    await late.settled();
    expect(late.epoch).toBe(1);
    expect(pageIds(late.doc)).toEqual([]);
  });
});
