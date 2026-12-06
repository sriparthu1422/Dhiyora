import * as Y from 'yjs';

/**
 * The whiteboard's Yjs document layout (Sprint 17, ADR 0020). The web app writes it; the server
 * reads it to decide who may change what (D4, D5).
 *
 * - `pages` (Y.Array of page IDs, in order): teacher only;
 * - `content` (Y.Map: page ID → Y.Array of items): each item is a Y.Map;
 * - `view` (Y.Map: `open`, `page`): whether the board is shown and the page everyone follows:
 *   teacher only.
 */
export const BOARD_ROOTS = { pages: 'pages', content: 'content', view: 'view' } as const;

/** Why a change was refused. */
export type BoardRefusal =
  /** The bytes are not a Yjs update. */
  | 'unreadable'
  /** The change depends on changes the server does not have: the page must load the board again. */
  | 'out-of-sync'
  /** A student tried to change or erase someone else's drawing. */
  | 'not-yours'
  /** A student tried to change pages, the board's view, or something only the teacher may. */
  | 'teacher-only';

export class BoardChangeRefused extends Error {
  constructor(readonly reason: BoardRefusal) {
    super(`Whiteboard change refused: ${reason}`);
  }
}

export interface BoardChange {
  /** False when the update held nothing new (sent again, for example). */
  changed: boolean;
}

export interface CheckRules {
  /** Students: only their own drawings (D4). The teacher may change anything. */
  restricted: boolean;
  /** Whether a Yjs client ID is the writer's own. */
  isOwn: (client: number) => boolean;
}

/**
 * The Yjs client IDs that wrote the structs in `update`. Throws 'unreadable'. (Read from the
 * structs themselves: `encodeStateVectorFromUpdate` only counts clients whose structs start at
 * clock 0, so it misses every change after a client's first.)
 */
export function writersOf(update: Uint8Array): number[] {
  try {
    const { structs } = Y.decodeUpdate(update);
    return [...new Set(structs.filter((s) => !(s instanceof Y.Skip)).map((s) => s.id.client))];
  } catch {
    throw new BoardChangeRefused('unreadable');
  }
}

/**
 * Applies `update` to `doc` and checks it against the rules. On refusal `doc` has already been
 * changed and must be thrown away (the caller loads the board again from the database).
 *
 * The check runs on what the update actually did, read from the Yjs transaction before its
 * clean-up: every struct it added and every struct it deleted, each traced up to its parents.
 */
export function applyChecked(doc: Y.Doc, update: Uint8Array, rules: CheckRules): BoardChange {
  let transaction: Y.Transaction | null = null;
  const capture = (tr: Y.Transaction) => {
    transaction = tr;
  };
  doc.on('afterTransaction', capture);
  try {
    Y.applyUpdate(doc, update, 'server');
  } catch {
    throw new BoardChangeRefused('unreadable');
  } finally {
    doc.off('afterTransaction', capture);
  }
  // Something it builds on is missing: nothing partial is accepted.
  if (doc.store.pendingStructs !== null || doc.store.pendingDs !== null) {
    throw new BoardChangeRefused('out-of-sync');
  }
  const tr = transaction as Y.Transaction | null;
  if (!tr) return { changed: false };

  const added = addedItems(doc, tr);
  const deleted: Y.Item[] = [];
  Y.iterateDeletedStructs(tr, tr.deleteSet, (struct) => {
    if (struct instanceof Y.Item) deleted.push(struct);
  });
  const changed = added.length > 0 || deleted.length > 0 || hasNewClock(tr);
  if (!rules.restricted) return { changed };

  const content = doc.getMap(BOARD_ROOTS.content);
  for (const item of added) {
    const top = topItemOf(item, content);
    if (top === null) throw new BoardChangeRefused('teacher-only');
    if (top === item) {
      // A new drawing on a page: it must be a Y.Map item.
      if (!(item.content instanceof Y.ContentType) || !(item.content.type instanceof Y.Map)) {
        throw new BoardChangeRefused('teacher-only');
      }
    } else if (!rules.isOwn(top.id.client)) {
      throw new BoardChangeRefused('not-yours');
    }
  }
  for (const item of deleted) {
    const top = topItemOf(item, content);
    if (top === null) throw new BoardChangeRefused('teacher-only');
    if (!rules.isOwn(top.id.client)) throw new BoardChangeRefused('not-yours');
  }
  return { changed };
}

/**
 * The drawing an item belongs to: the ancestor directly inside a page's list (possibly the item
 * itself). Null when the item is not inside a page: pages, the view, or anything else at the top.
 */
export function topItemOf(item: Y.Item, content: Y.Map<unknown>): Y.Item | null {
  let current = item;
  for (;;) {
    const parent = current.parent;
    if (!(parent instanceof Y.AbstractType)) return null;
    const holder = parent._item;
    if (holder === null) return null; // directly under a top-level type
    if (holder.parent === content) return current; // `parent` is a page's list of drawings
    current = holder;
  }
}

/** Items the transaction added (new structs, by client, from the clock each client had before). */
function addedItems(doc: Y.Doc, tr: Y.Transaction): Y.Item[] {
  const items: Y.Item[] = [];
  for (const [client, after] of tr.afterState) {
    const before = tr.beforeState.get(client) ?? 0;
    if (after <= before) continue;
    const structs = doc.store.clients.get(client) ?? [];
    for (let i = Y.findIndexSS(structs, before); i < structs.length; i++) {
      const struct = structs[i];
      if (struct instanceof Y.Item) items.push(struct);
    }
  }
  return items;
}

function hasNewClock(tr: Y.Transaction): boolean {
  for (const [client, after] of tr.afterState) {
    if (after > (tr.beforeState.get(client) ?? 0)) return true;
  }
  return false;
}

/** A board built from its saved state and the changes saved after it. */
export function buildBoard(state: Uint8Array | null, updates: Uint8Array[]): Y.Doc {
  const doc = new Y.Doc({ gc: true });
  if (state && state.length > 0) Y.applyUpdate(doc, state);
  for (const update of updates) Y.applyUpdate(doc, update);
  return doc;
}

/** The whole board as one update, without building it (deleted content is not dropped). */
export function mergeBoard(state: Uint8Array | null, updates: Uint8Array[]): Uint8Array {
  const parts = state && state.length > 0 ? [state, ...updates] : updates;
  if (parts.length === 0) return Y.encodeStateAsUpdate(new Y.Doc());
  return parts.length === 1 ? parts[0]! : Y.mergeUpdates(parts);
}

/** What a reader with state vector `since` is missing. Throws 'unreadable' for a bad vector. */
export function missingSince(board: Uint8Array, since: Uint8Array): Uint8Array {
  try {
    return Y.diffUpdate(board, since);
  } catch {
    throw new BoardChangeRefused('unreadable');
  }
}

/** Strict base64 (the alphabet, padded to a multiple of 4). */
export function decodeBase64(value: string): Uint8Array | null {
  if (value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return null;
  return new Uint8Array(Buffer.from(value, 'base64'));
}

export function encodeBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
}

/** A copy with its own ArrayBuffer, as the database client expects for binary columns. */
export function bytes(value: Uint8Array): Uint8Array<ArrayBuffer> {
  return new Uint8Array(value);
}
