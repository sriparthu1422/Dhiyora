'use client';

import type Konva from 'konva';
import { useEffect, useRef, useState } from 'react';
import {
  Arrow,
  Ellipse,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  Stage,
  Text,
  Transformer,
} from 'react-konva';
import type * as Y from 'yjs';
import {
  addItem,
  BOARD_HEIGHT,
  BOARD_WIDTH,
  type BoardItem,
  type BoardTool,
  deleteItems,
  type DrawingRights,
  extendStroke,
  mayChange,
  updateItem,
} from '@/lib/whiteboard';

/**
 * The board's canvas (Sprint 17): Konva draws the items of one page on a fixed 1920 × 1080 page
 * scaled to the available width. Every change goes into the Yjs document; nothing is drawn that
 * is not in it, except the shape being dragged out. Loaded in the browser only (no server render).
 */
export interface WhiteboardCanvasProps {
  doc: Y.Doc;
  pageId: string;
  items: BoardItem[];
  tool: BoardTool;
  color: string;
  size: number;
  rights: DrawingRights;
  /** The page's width in screen pixels. */
  width: number;
  imageUrl: (fileId: string) => string;
  /** A new stroke or shape starts: undo treats it as one step. */
  onBeginChange: () => void;
  /** The text tool was used at this board position. */
  onTextAt: (x: number, y: number) => void;
  onStage: (stage: Konva.Stage | null) => void;
  selected: string | null;
  onSelect: (id: string | null) => void;
}

type Draft = {
  type: 'rect' | 'ellipse' | 'line' | 'arrow';
  x0: number;
  y0: number;
  x1: number;
  y1: number;
};

const SHAPE_TOOLS = new Set(['rect', 'ellipse', 'line', 'arrow']);
const RESIZABLE = new Set(['rect', 'ellipse', 'image']);

export default function WhiteboardCanvas(props: WhiteboardCanvasProps) {
  const { doc, pageId, items, tool, color, size, rights, width } = props;
  const scale = width / BOARD_WIDTH;
  const height = Math.round(BOARD_HEIGHT * scale);
  const stageRef = useRef<Konva.Stage | null>(null);
  const transformerRef = useRef<Konva.Transformer | null>(null);
  const stroke = useRef<{ id: string; last: [number, number] } | null>(null);
  const erasing = useRef(false);
  const [draft, setDraft] = useState<Draft | null>(null);

  const { onStage, selected } = props;
  useEffect(() => {
    onStage(stageRef.current);
    return () => onStage(null);
  }, [onStage]);

  // The resize handles follow the selected drawing.
  useEffect(() => {
    const tr = transformerRef.current;
    const stage = stageRef.current;
    if (!tr || !stage) return;
    const item = items.find((i) => i.id === selected);
    const node = item && RESIZABLE.has(item.type) ? stage.findOne(`#${CSS.escape(item.id)}`) : null;
    tr.nodes(node ? [node] : []);
    tr.getLayer()?.batchDraw();
  }, [selected, items]);

  /** The pointer's board position (1920 × 1080). */
  const point = (): [number, number] | null => {
    const p = stageRef.current?.getPointerPosition();
    if (!p) return null;
    return [clamp(p.x / scale, 0, BOARD_WIDTH), clamp(p.y / scale, 0, BOARD_HEIGHT)];
  };

  const byId = (id: string) => items.find((i) => i.id === id);

  const eraseUnderPointer = () => {
    const stage = stageRef.current;
    const p = stage?.getPointerPosition();
    if (!stage || !p) return;
    const shape = stage.getIntersection(p);
    const item = shape ? byId(shape.id()) : undefined;
    if (item && mayChange(rights, item)) deleteItems(doc, pageId, [item.id]);
  };

  const onDown = (e: Konva.KonvaEventObject<PointerEvent>) => {
    if (!rights.draw) return;
    const p = point();
    if (!p) return;
    if (tool === 'select') {
      const item = e.target === e.target.getStage() ? undefined : byId(e.target.id());
      props.onSelect(item && mayChange(rights, item) ? item.id : null);
      return;
    }
    props.onSelect(null);
    if (tool === 'pen') {
      props.onBeginChange();
      const id = addItem(doc, pageId, { type: 'pen', x: 0, y: 0, points: p, color, size });
      stroke.current = id ? { id, last: p } : null;
    } else if (tool === 'eraser') {
      props.onBeginChange();
      erasing.current = true;
      eraseUnderPointer();
    } else if (tool === 'text') {
      // Stops the click's mouse events moving focus away from the new text box at once.
      e.evt.preventDefault();
      props.onTextAt(p[0], p[1]);
    } else if (SHAPE_TOOLS.has(tool)) {
      setDraft({ type: tool as Draft['type'], x0: p[0], y0: p[1], x1: p[0], y1: p[1] });
    }
  };

  const onMove = () => {
    if (stroke.current) {
      const p = point();
      if (!p) return;
      const [lx, ly] = stroke.current.last;
      // Skip points closer than a pixel or two: smaller updates, same line.
      if (Math.hypot(p[0] - lx, p[1] - ly) < 2) return;
      stroke.current.last = p;
      extendStroke(doc, pageId, stroke.current.id, p);
    } else if (erasing.current) {
      eraseUnderPointer();
    } else if (draft) {
      const p = point();
      if (p) setDraft({ ...draft, x1: p[0], y1: p[1] });
    }
  };

  const onUp = () => {
    stroke.current = null;
    erasing.current = false;
    if (!draft) return;
    setDraft(null);
    const { type, x0, y0, x1, y1 } = draft;
    if (Math.hypot(x1 - x0, y1 - y0) < 4) return; // a click, not a shape
    props.onBeginChange();
    if (type === 'line' || type === 'arrow') {
      addItem(doc, pageId, { type, x: 0, y: 0, points: [x0, y0, x1, y1], color, size });
    } else {
      addItem(doc, pageId, {
        type,
        x: Math.min(x0, x1),
        y: Math.min(y0, y1),
        w: Math.abs(x1 - x0),
        h: Math.abs(y1 - y0),
        color,
        size,
      });
    }
  };

  const movable = (item: BoardItem) =>
    tool === 'select' && item.id === selected && mayChange(rights, item);

  const moved = (item: BoardItem, node: Konva.Node) => {
    if (item.type === 'ellipse') {
      updateItem(doc, pageId, item.id, { x: node.x() - item.w / 2, y: node.y() - item.h / 2 });
    } else {
      updateItem(doc, pageId, item.id, { x: node.x(), y: node.y() });
    }
  };

  const resized = (item: BoardItem, node: Konva.Node) => {
    const w = Math.max(8, item.w * node.scaleX());
    const h = Math.max(8, item.h * node.scaleY());
    node.scale({ x: 1, y: 1 });
    const x = item.type === 'ellipse' ? node.x() - w / 2 : node.x();
    const y = item.type === 'ellipse' ? node.y() - h / 2 : node.y();
    updateItem(doc, pageId, item.id, { x, y, w, h });
  };

  return (
    <Stage
      ref={stageRef}
      width={width}
      height={height}
      scaleX={scale}
      scaleY={scale}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerLeave={onUp}
      style={{ touchAction: rights.draw && tool !== 'select' ? 'none' : 'auto' }}
    >
      <Layer>
        {/* A white page, so exported pictures are not transparent. */}
        <Rect
          x={0}
          y={0}
          width={BOARD_WIDTH}
          height={BOARD_HEIGHT}
          fill="#ffffff"
          listening={false}
        />
        {items.map((item) => (
          <ItemShape
            key={item.id}
            item={item}
            imageUrl={props.imageUrl}
            draggable={movable(item)}
            onMoved={(node) => moved(item, node)}
            onResized={(node) => resized(item, node)}
          />
        ))}
        {draft && <DraftShape draft={draft} color={color} size={size} />}
        <Transformer
          ref={transformerRef}
          rotateEnabled={false}
          keepRatio={false}
          ignoreStroke
          borderStroke="#4f46e5"
          anchorStroke="#4f46e5"
        />
      </Layer>
    </Stage>
  );
}

function ItemShape({
  item,
  imageUrl,
  draggable,
  onMoved,
  onResized,
}: {
  item: BoardItem;
  imageUrl: (fileId: string) => string;
  draggable: boolean;
  onMoved: (node: Konva.Node) => void;
  onResized: (node: Konva.Node) => void;
}) {
  const common = {
    id: item.id,
    draggable,
    onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => onMoved(e.target),
    onTransformEnd: (e: Konva.KonvaEventObject<Event>) => onResized(e.target),
  };
  const stroke = {
    stroke: item.color,
    strokeWidth: item.size,
    hitStrokeWidth: Math.max(24, item.size),
  };
  switch (item.type) {
    case 'pen':
      return (
        <Line
          {...common}
          {...stroke}
          x={item.x}
          y={item.y}
          points={item.points.length === 2 ? [...item.points, ...item.points] : item.points}
          lineCap="round"
          lineJoin="round"
          tension={0.3}
        />
      );
    case 'line':
      return (
        <Line {...common} {...stroke} x={item.x} y={item.y} points={item.points} lineCap="round" />
      );
    case 'arrow':
      return (
        <Arrow
          {...common}
          {...stroke}
          x={item.x}
          y={item.y}
          points={item.points}
          fill={item.color}
          pointerLength={item.size * 3 + 8}
          pointerWidth={item.size * 3 + 8}
        />
      );
    case 'rect':
      return <Rect {...common} {...stroke} x={item.x} y={item.y} width={item.w} height={item.h} />;
    case 'ellipse':
      return (
        <Ellipse
          {...common}
          {...stroke}
          x={item.x + item.w / 2}
          y={item.y + item.h / 2}
          radiusX={item.w / 2}
          radiusY={item.h / 2}
        />
      );
    case 'text':
      return (
        <Text
          {...common}
          x={item.x}
          y={item.y}
          text={item.text}
          fontSize={item.size}
          fontFamily="system-ui, sans-serif"
          fill={item.color}
          width={Math.max(40, BOARD_WIDTH - item.x - 16)}
          wrap="word"
        />
      );
    case 'image':
      return <BoardImage {...common} item={item} url={imageUrl(item.fileId)} />;
  }
}

/** Images come from the site's own address, so the canvas can still be exported (D7). */
const imageCache = new Map<string, HTMLImageElement>();

function BoardImage({
  item,
  url,
  ...common
}: {
  item: BoardItem;
  url: string;
  id: string;
  draggable: boolean;
  onDragEnd: (e: Konva.KonvaEventObject<DragEvent>) => void;
  onTransformEnd: (e: Konva.KonvaEventObject<Event>) => void;
}) {
  const [image, setImage] = useState<HTMLImageElement | null>(() => {
    const cached = imageCache.get(url);
    return cached?.complete ? cached : null;
  });
  useEffect(() => {
    if (image) return;
    let cancelled = false;
    const img = imageCache.get(url) ?? new window.Image();
    if (!imageCache.has(url)) {
      img.src = url;
      imageCache.set(url, img);
    }
    const done = () => !cancelled && setImage(img);
    if (img.complete && img.naturalWidth > 0) done();
    else img.addEventListener('load', done, { once: true });
    return () => {
      cancelled = true;
      img.removeEventListener('load', done);
    };
  }, [url, image]);
  if (!image) {
    return (
      <Rect
        {...common}
        x={item.x}
        y={item.y}
        width={item.w}
        height={item.h}
        fill="#f1effe"
        stroke="#d0c9f8"
        strokeWidth={2}
      />
    );
  }
  return (
    <KonvaImage {...common} image={image} x={item.x} y={item.y} width={item.w} height={item.h} />
  );
}

function DraftShape({ draft, color, size }: { draft: Draft; color: string; size: number }) {
  const { type, x0, y0, x1, y1 } = draft;
  const style = { stroke: color, strokeWidth: size, dash: [12, 8], listening: false };
  if (type === 'line') return <Line {...style} points={[x0, y0, x1, y1]} />;
  if (type === 'arrow') return <Arrow {...style} points={[x0, y0, x1, y1]} fill={color} />;
  const x = Math.min(x0, x1);
  const y = Math.min(y0, y1);
  const w = Math.abs(x1 - x0);
  const h = Math.abs(y1 - y0);
  if (type === 'rect') return <Rect {...style} x={x} y={y} width={w} height={h} />;
  return <Ellipse {...style} x={x + w / 2} y={y + h / 2} radiusX={w / 2} radiusY={h / 2} />;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
