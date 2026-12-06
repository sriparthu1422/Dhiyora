import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  applyChecked,
  BOARD_ROOTS,
  BoardChangeRefused,
  buildBoard,
  decodeBase64,
  encodeBase64,
  mergeBoard,
  missingSince,
  writersOf,
} from './whiteboard-check.js';

/** A browser's copy of the board, collecting the updates it would send. */
function browser(server: Y.Doc) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(server), 'remote');
  const sent: Uint8Array[] = [];
  doc.on('update', (u: Uint8Array, origin: unknown) => {
    if (origin !== 'remote') sent.push(u);
  });
  const change = (fn: () => void): Uint8Array => {
    sent.length = 0;
    doc.transact(fn);
    return Y.mergeUpdates(sent);
  };
  const page = (id = 'p1') => doc.getMap<Y.Array<Y.Map<unknown>>>(BOARD_ROOTS.content).get(id)!;
  const draw = (id: string, pageId = 'p1') =>
    change(() => {
      const item = new Y.Map<unknown>();
      page(pageId).push([item]);
      item.set('id', id);
      item.set('type', 'pen');
      item.set('x', 0);
      const points = new Y.Array<number>();
      item.set('points', points);
      points.push([1, 2, 3, 4]);
    });
  const find = (id: string) => {
    const items = page().toArray();
    const index = items.findIndex((m) => m.get('id') === id);
    return { index, item: items[index]! };
  };
  return { doc, change, page, draw, find };
}

/** The server's board with one page, made by the teacher. */
function setUp() {
  const server = new Y.Doc();
  const teacher = browser(server);
  const firstPage = teacher.change(() => {
    teacher.doc.getArray<string>(BOARD_ROOTS.pages).push(['p1']);
    teacher.doc.getMap(BOARD_ROOTS.content).set('p1', new Y.Array());
    teacher.doc.getMap(BOARD_ROOTS.view).set('page', 'p1');
  });
  applyChecked(server, firstPage, { restricted: false, isOwn: () => true });
  return { server, teacher };
}

const teacherRules = { restricted: false, isOwn: () => true };
const studentRules = (b: { doc: Y.Doc }) => ({
  restricted: true,
  isOwn: (client: number) => client === b.doc.clientID,
});

/** Delivers the server's state to a browser (as the room relay would). */
function sync(from: Y.Doc, to: { doc: Y.Doc }) {
  Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from), 'remote');
}

function refusal(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (error) {
    if (error instanceof BoardChangeRefused) return error.reason;
    throw error;
  }
}

describe('whiteboard change check (D4)', () => {
  it('accepts a teacher drawing and a student drawing on the page', () => {
    const { server, teacher } = setUp();
    expect(applyChecked(server, teacher.draw('t1'), teacherRules)).toEqual({ changed: true });
    const student = browser(server);
    expect(applyChecked(server, student.draw('s1'), studentRules(student))).toEqual({
      changed: true,
    });
    expect(server.getMap(BOARD_ROOTS.content).get('p1')).toBeInstanceOf(Y.Array);
    expect((server.getMap(BOARD_ROOTS.content).get('p1') as Y.Array<unknown>).length).toBe(2);
  });

  it('lets a student move, extend and erase their own drawing', () => {
    const { server } = setUp();
    const student = browser(server);
    applyChecked(server, student.draw('s1'), studentRules(student));
    const move = student.change(() => student.find('s1').item.set('x', 40));
    expect(applyChecked(server, move, studentRules(student)).changed).toBe(true);
    const extend = student.change(() =>
      (student.find('s1').item.get('points') as Y.Array<number>).push([5, 6]),
    );
    expect(applyChecked(server, extend, studentRules(student)).changed).toBe(true);
    const erase = student.change(() => student.page().delete(student.find('s1').index, 1));
    expect(applyChecked(server, erase, studentRules(student)).changed).toBe(true);
  });

  it('lets a student erase their drawing after the teacher moved it', () => {
    const { server, teacher } = setUp();
    const student = browser(server);
    applyChecked(server, student.draw('s1'), studentRules(student));
    sync(server, teacher);
    applyChecked(
      server,
      teacher.change(() => teacher.find('s1').item.set('x', 99)),
      teacherRules,
    );
    sync(server, student);
    const erase = student.change(() => student.page().delete(student.find('s1').index, 1));
    expect(refusal(() => applyChecked(server, erase, studentRules(student)))).toBeNull();
  });

  it.each([
    ['erase', (s: ReturnType<typeof browser>) => s.page().delete(s.find('t1').index, 1)],
    ['move', (s: ReturnType<typeof browser>) => s.find('t1').item.set('x', 5)],
    [
      'add points to',
      (s: ReturnType<typeof browser>) =>
        (s.find('t1').item.get('points') as Y.Array<number>).push([9, 9]),
    ],
    [
      'delete points of',
      (s: ReturnType<typeof browser>) =>
        (s.find('t1').item.get('points') as Y.Array<number>).delete(0, 2),
    ],
  ])('refuses a student who tries to %s the teacher’s drawing', (_case, act) => {
    const { server, teacher } = setUp();
    applyChecked(server, teacher.draw('t1'), teacherRules);
    const student = browser(server);
    const forged = student.change(() => act(student));
    expect(refusal(() => applyChecked(server, forged, studentRules(student)))).toBe('not-yours');
  });

  it('refuses a student who changes another student’s drawing', () => {
    const { server } = setUp();
    const a = browser(server);
    applyChecked(server, a.draw('a1'), studentRules(a));
    const b = browser(server);
    const forged = b.change(() => b.find('a1').item.set('color', '#ff0000'));
    expect(refusal(() => applyChecked(server, forged, studentRules(b)))).toBe('not-yours');
  });

  it.each([
    ['add a page', (s: ReturnType<typeof browser>) => s.doc.getArray('pages').push(['p2'])],
    [
      'create a page list',
      (s: ReturnType<typeof browser>) => s.doc.getMap('content').set('p2', new Y.Array()),
    ],
    [
      'change the page everyone sees',
      (s: ReturnType<typeof browser>) => s.doc.getMap('view').set('page', 'p9'),
    ],
    ['hide the board', (s: ReturnType<typeof browser>) => s.doc.getMap('view').set('open', false)],
    [
      'write a new top-level type',
      (s: ReturnType<typeof browser>) => s.doc.getMap('extra').set('a', 1),
    ],
    [
      'put a plain value on a page',
      (s: ReturnType<typeof browser>) => s.page().push([42 as never]),
    ],
    ['clear the page', (s: ReturnType<typeof browser>) => s.doc.getMap('content').delete('p1')],
  ])('refuses a student who tries to %s', (_case, act) => {
    const { server } = setUp();
    const student = browser(server);
    const forged = student.change(() => act(student));
    expect(refusal(() => applyChecked(server, forged, studentRules(student)))).toBe('teacher-only');
  });

  it('lets the teacher change anything', () => {
    const { server, teacher } = setUp();
    const student = browser(server);
    applyChecked(server, student.draw('s1'), studentRules(student));
    sync(server, teacher);
    const clear = teacher.change(() => {
      teacher.page().delete(0, teacher.page().length);
      teacher.doc.getArray('pages').push(['p2']);
      teacher.doc.getMap('content').set('p2', new Y.Array());
      teacher.doc.getMap('view').set('page', 'p2');
    });
    expect(applyChecked(server, clear, teacherRules).changed).toBe(true);
  });

  it('refuses a change that builds on one the server does not have', () => {
    const { server } = setUp();
    const student = browser(server);
    student.draw('s1'); // never sent
    const next = student.change(() => student.find('s1').item.set('x', 3));
    expect(refusal(() => applyChecked(server, next, studentRules(student)))).toBe('out-of-sync');
  });

  it('refuses bytes that are not a Yjs update', () => {
    const { server } = setUp();
    const junk = new Uint8Array([255, 255, 255, 255, 255, 1, 2, 3]);
    expect(refusal(() => applyChecked(server, junk, teacherRules))).toBe('unreadable');
    expect(refusal(() => writersOf(junk))).toBe('unreadable');
  });

  it('reports a repeated change as nothing new', () => {
    const { server, teacher } = setUp();
    const update = teacher.draw('t1');
    expect(applyChecked(server, update, teacherRules).changed).toBe(true);
    expect(applyChecked(server, update, teacherRules).changed).toBe(false);
  });

  it('names the clients that wrote an update', () => {
    const { server } = setUp();
    const student = browser(server);
    expect(writersOf(student.draw('s1'))).toEqual([student.doc.clientID]);
    // Also for later changes, which do not start at clock 0.
    expect(writersOf(student.draw('s2'))).toEqual([student.doc.clientID]);
    expect(writersOf(student.change(() => student.find('s1').item.set('x', 1)))).toEqual([
      student.doc.clientID,
    ]);
  });
});

describe('board storage helpers', () => {
  it('builds, merges and diffs a board the same way', () => {
    const { server, teacher } = setUp();
    const state = Y.encodeStateAsUpdate(server);
    const u1 = teacher.draw('t1');
    const u2 = teacher.draw('t2');
    const built = buildBoard(state, [u1, u2]);
    const merged = mergeBoard(state, [u1, u2]);
    const fromMerged = new Y.Doc();
    Y.applyUpdate(fromMerged, merged);
    expect(fromMerged.getMap('content').toJSON()).toEqual(built.getMap('content').toJSON());

    // A reader who has the state only is missing exactly the two drawings.
    const reader = new Y.Doc();
    Y.applyUpdate(reader, state);
    Y.applyUpdate(reader, missingSince(merged, Y.encodeStateVector(reader)));
    expect(reader.getMap('content').toJSON()).toEqual(built.getMap('content').toJSON());
  });

  it('gives an empty board when nothing was saved', () => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, mergeBoard(null, []));
    expect(doc.getArray('pages').length).toBe(0);
  });

  it('reads only strict base64', () => {
    const bytes = new Uint8Array([0, 1, 2, 250]);
    expect(decodeBase64(encodeBase64(bytes))).toEqual(bytes);
    expect(decodeBase64('abc')).toBeNull();
    expect(decodeBase64('ab$=')).toBeNull();
    expect(decodeBase64('')).toEqual(new Uint8Array());
  });
});
