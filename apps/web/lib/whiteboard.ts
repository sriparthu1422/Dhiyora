import type { LiveMyControls, WhiteboardEvent } from '@dhiyora/types';
import * as Y from 'yjs';

/**
 * The live class whiteboard's document (Sprint 17, ADR 0020): a Yjs document that every page
 * edits and the API checks. The layout must match the API's (apps/api/src/live/whiteboard-check.ts):
 *
 * - `pages`: Y.Array of page IDs, in order (teacher only);
 * - `content`: Y.Map of page ID → Y.Array of drawings (each a Y.Map);
 * - `view`: Y.Map with `open` (the board is shown) and `page` (the page everyone follows).
 */

/** Everyone draws on the same fixed 16:9 page, scaled to their screen (S17-1). */
export const BOARD_WIDTH = 1920;
export const BOARD_HEIGHT = 1080;

/** Changes made on this page: undoable by its own undo button only (WB-04). */
export const LOCAL_ORIGIN = Symbol('whiteboard-local');
/** Pages and the view: saved and sent like drawings, but not undone. */
export const LAYOUT_ORIGIN = Symbol('whiteboard-layout');
/** Changes from the server (other people, or this page's saved board). */
export const REMOTE_ORIGIN = 'remote';

export type BoardTool =
  'select' | 'pen' | 'eraser' | 'text' | 'rect' | 'ellipse' | 'line' | 'arrow';

export type ItemType = 'pen' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'text' | 'image';

/**
 * Ink colours (D6, approved by the owner): black and white, the five brand colours, and red,
 * orange and green for marking. They are classroom content, not the site's own colours.
 */
export const INK_COLOURS = [
  { name: 'Black', value: '#111827' },
  { name: 'White', value: '#ffffff' },
  { name: 'Indigo', value: '#4f46e5' },
  { name: 'Violet', value: '#7c3aed' },
  { name: 'Sky Blue', value: '#0284c7' },
  { name: 'Lavender', value: '#b4a9f2' },
  { name: 'Mint', value: '#2eaf8e' },
  { name: 'Red', value: '#dc2626' },
  { name: 'Orange', value: '#ea580c' },
  { name: 'Green', value: '#16a34a' },
] as const;

export const STROKE_SIZES = [
  { name: 'Thin', value: 3 },
  { name: 'Medium', value: 6 },
  { name: 'Thick', value: 12 },
] as const;

/** Text size grows with the chosen stroke size. */
export const textSizeFor = (stroke: number) => (stroke <= 3 ? 28 : stroke <= 6 ? 40 : 64);

export const TEXT_MAX_LENGTH = 500;

/** One drawing, as the canvas draws it. */
export interface BoardItem {
  id: string;
  type: ItemType;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Pen: x, y pairs relative to (x, y). Line and arrow: the two ends. */
  points: number[];
  color: string;
  /** Stroke width, or font size for text. */
  size: number;
  text: string;
  fileId: string;
  /** The Yjs client that created it: decides whose drawing it is (D4). */
  client: number;
}

type ItemMap = Y.Map<unknown>;

export function parts(doc: Y.Doc) {
  return {
    pages: doc.getArray<string>('pages'),
    content: doc.getMap<Y.Array<ItemMap>>('content'),
    view: doc.getMap<unknown>('view'),
  };
}

/** Page IDs in order (each once, and only pages that exist). */
export function pageIds(doc: Y.Doc): string[] {
  const { pages, content } = parts(doc);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of pages.toArray()) {
    if (!seen.has(id) && content.get(id) instanceof Y.Array) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/** The page everyone follows: the teacher's choice, or the first page. */
export function currentPage(doc: Y.Doc): string | null {
  const ids = pageIds(doc);
  const chosen = parts(doc).view.get('page');
  return typeof chosen === 'string' && ids.includes(chosen) ? chosen : (ids[0] ?? null);
}

export function isOpen(doc: Y.Doc): boolean {
  return parts(doc).view.get('open') === true;
}

function list(doc: Y.Doc, pageId: string): Y.Array<ItemMap> | null {
  const value = parts(doc).content.get(pageId);
  return value instanceof Y.Array ? value : null;
}

const num = (value: unknown, fallback = 0) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const str = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback);
const ITEM_TYPES = new Set<ItemType>(['pen', 'rect', 'ellipse', 'line', 'arrow', 'text', 'image']);

/** A drawing read from the document; anything malformed is skipped (null). */
export function readItem(map: ItemMap): BoardItem | null {
  if (!(map instanceof Y.Map)) return null;
  const type = map.get('type');
  const id = map.get('id');
  if (typeof id !== 'string' || !ITEM_TYPES.has(type as ItemType)) return null;
  const raw = map.get('points');
  const points =
    raw instanceof Y.Array
      ? (raw.toArray() as unknown[]).filter((n): n is number => typeof n === 'number')
      : Array.isArray(raw)
        ? (raw as unknown[]).filter((n): n is number => typeof n === 'number')
        : [];
  return {
    id,
    type: type as ItemType,
    x: num(map.get('x')),
    y: num(map.get('y')),
    w: num(map.get('w')),
    h: num(map.get('h')),
    points,
    color: str(map.get('color'), '#111827'),
    size: num(map.get('size'), 3),
    text: str(map.get('text')).slice(0, TEXT_MAX_LENGTH),
    fileId: str(map.get('fileId')),
    client: map._item?.id.client ?? -1,
  };
}

export function itemsOn(doc: Y.Doc, pageId: string | null): BoardItem[] {
  if (!pageId) return [];
  const items = list(doc, pageId);
  if (!items) return [];
  return items.toArray().flatMap((m) => readItem(m) ?? []);
}

function findItem(doc: Y.Doc, pageId: string, id: string) {
  const items = list(doc, pageId);
  if (!items) return null;
  const all = items.toArray();
  const index = all.findIndex((m) => m.get('id') === id);
  return index < 0 ? null : { items, index, map: all[index]! };
}

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

// ── Teacher: pages and the view (D5) ───────────────────────────────────

/** Adds a page after the others and shows it to everyone. Returns its ID. */
export function addPage(doc: Y.Doc): string {
  const id = newId();
  doc.transact(() => {
    const { pages, content, view } = parts(doc);
    content.set(id, new Y.Array<ItemMap>());
    pages.push([id]);
    view.set('page', id);
  }, LAYOUT_ORIGIN);
  return id;
}

/** Shows or hides the board for everyone; the first page is made when it is first shown. */
export function setOpen(doc: Y.Doc, open: boolean): void {
  doc.transact(() => {
    if (open && pageIds(doc).length === 0) addPage(doc);
    parts(doc).view.set('open', open);
  }, LAYOUT_ORIGIN);
}

export function goToPage(doc: Y.Doc, pageId: string): void {
  doc.transact(() => parts(doc).view.set('page', pageId), LAYOUT_ORIGIN);
}

// ── Drawing (WB-01) ────────────────────────────────────────────────────

export interface NewItem {
  type: ItemType;
  x: number;
  y: number;
  w?: number;
  h?: number;
  points?: number[];
  color: string;
  size: number;
  text?: string;
  fileId?: string;
}

/** Adds a drawing on top of the page. Returns its ID. */
export function addItem(doc: Y.Doc, pageId: string, item: NewItem): string | null {
  const items = list(doc, pageId);
  if (!items) return null;
  const id = newId();
  doc.transact(() => {
    const map = new Y.Map<unknown>();
    items.push([map]);
    map.set('id', id);
    map.set('type', item.type);
    map.set('x', round(item.x));
    map.set('y', round(item.y));
    map.set('color', item.color);
    map.set('size', item.size);
    if (item.w !== undefined) map.set('w', round(item.w));
    if (item.h !== undefined) map.set('h', round(item.h));
    if (item.type === 'pen') {
      // Pen points grow while drawing, so others see the stroke as it is drawn (WB-02).
      const points = new Y.Array<number>();
      map.set('points', points);
      if (item.points?.length) points.push(item.points.map(round));
    } else if (item.points) {
      map.set('points', item.points.map(round));
    }
    if (item.text !== undefined) map.set('text', item.text.slice(0, TEXT_MAX_LENGTH));
    if (item.fileId !== undefined) map.set('fileId', item.fileId);
  }, LOCAL_ORIGIN);
  return id;
}

/** Adds points to a pen stroke being drawn. */
export function extendStroke(doc: Y.Doc, pageId: string, id: string, points: number[]): void {
  const found = findItem(doc, pageId, id);
  const target = found?.map.get('points');
  if (!(target instanceof Y.Array) || points.length === 0) return;
  doc.transact(() => target.push(points.map(round)), LOCAL_ORIGIN);
}

/** Changes a drawing's position, size or end points. */
export function updateItem(
  doc: Y.Doc,
  pageId: string,
  id: string,
  patch: Partial<Pick<BoardItem, 'x' | 'y' | 'w' | 'h' | 'points'>>,
): void {
  const found = findItem(doc, pageId, id);
  if (!found) return;
  doc.transact(() => {
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'points') {
        // A pen stroke's own points stay; lines and arrows get new ends.
        if (!(found.map.get('points') instanceof Y.Array)) {
          found.map.set('points', (value as number[]).map(round));
        }
      } else if (typeof value === 'number' && found.map.get(key) !== round(value)) {
        found.map.set(key, round(value));
      }
    }
  }, LOCAL_ORIGIN);
}

/** Removes drawings (the object eraser, D6). */
export function deleteItems(doc: Y.Doc, pageId: string, ids: string[]): void {
  const items = list(doc, pageId);
  if (!items || ids.length === 0) return;
  const remove = new Set(ids);
  doc.transact(() => {
    const all = items.toArray();
    for (let i = all.length - 1; i >= 0; i--) {
      if (remove.has(str(all[i]!.get('id')))) items.delete(i, 1);
    }
  }, LOCAL_ORIGIN);
}

/** "Clear": the teacher clears the page; a student clears only their own drawings. */
export function clearPage(doc: Y.Doc, pageId: string, mayErase: (item: BoardItem) => boolean) {
  const ids = itemsOn(doc, pageId)
    .filter(mayErase)
    .map((i) => i.id);
  deleteItems(doc, pageId, ids);
  return ids.length;
}

const round = (n: number) => Math.round(n * 10) / 10;

// ── Permissions on this page (the server checks again, D3 and D4) ──────

export interface DrawingRights {
  /** The class's teacher while the class is live. */
  manage: boolean;
  /** May draw now. */
  draw: boolean;
  /** Yjs client IDs whose drawings are the reader's own. */
  own: Set<number>;
}

/** Whether the reader may move, change or erase this drawing. */
export function mayChange(rights: DrawingRights, item: BoardItem): boolean {
  return rights.draw && (rights.manage || rights.own.has(item.client));
}

/** A student may draw when the class is live, they are not removed, and the teacher allows it. */
export function studentMayDraw(
  live: boolean,
  studentsCanDraw: boolean,
  me: Pick<LiveMyControls, 'whiteboardAllowed' | 'blocked'> | null,
): boolean {
  if (!live || me?.blocked) return false;
  return studentsCanDraw || me?.whiteboardAllowed === true;
}

// ── Summary for screen readers and tests ──────────────────────────────

const NOUN: Record<ItemType, string> = {
  pen: 'drawing',
  rect: 'rectangle',
  ellipse: 'ellipse',
  line: 'line',
  arrow: 'arrow',
  text: 'text',
  image: 'image',
};

/** "Page 1 of 2, 3 items: 2 drawings, 1 text. Text: Hello." */
export function boardSummary(doc: Y.Doc, pageId: string | null): string {
  const ids = pageIds(doc);
  if (!pageId || ids.length === 0) return 'The whiteboard is empty.';
  const items = itemsOn(doc, pageId);
  const head = `Page ${ids.indexOf(pageId) + 1} of ${ids.length}, ${items.length} ${
    items.length === 1 ? 'item' : 'items'
  }`;
  if (items.length === 0) return `${head}.`;
  const counts = new Map<ItemType, number>();
  for (const item of items) counts.set(item.type, (counts.get(item.type) ?? 0) + 1);
  const kinds = [...counts]
    .map(([type, n]) => `${n} ${NOUN[type]}${n === 1 || type === 'text' ? '' : 's'}`)
    .join(', ');
  const texts = items.filter((i) => i.type === 'text' && i.text).map((i) => i.text);
  return `${head}: ${kinds}.${texts.length ? ` Text: ${texts.join('; ')}.` : ''}`;
}

// ── Transport helpers ─────────────────────────────────────────────────

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Reads a whiteboard event from the room. Anything that is not exactly one of the shapes the API
 * sends is ignored (null).
 */
export function parseWhiteboardEvent(payload: Uint8Array): WhiteboardEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object') return null;
  const event = value as Record<string, unknown>;
  const epoch = event.epoch;
  const validEpoch = typeof epoch === 'number' && Number.isInteger(epoch) && epoch >= 0;
  switch (event.type) {
    case 'update':
      return validEpoch && typeof event.update === 'string'
        ? { type: 'update', epoch: epoch as number, update: event.update }
        : null;
    case 'fetch':
    case 'reset':
      return validEpoch ? { type: event.type, epoch: epoch as number } : null;
    case 'settings':
      return typeof event.studentsCanDraw === 'boolean'
        ? { type: 'settings', studentsCanDraw: event.studentsCanDraw }
        : null;
    default:
      return null;
  }
}

/** The file name of an exported page. */
export function exportName(title: string, page: number): string {
  const base = title
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 60);
  return `${base || 'whiteboard'}-page-${page}.png`;
}
