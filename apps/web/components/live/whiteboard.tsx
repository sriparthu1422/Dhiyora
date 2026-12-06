'use client';

import type { LiveMyControls, WhiteboardEvent, WhiteboardState } from '@dhiyora/types';
import { checkWhiteboardImage, WHITEBOARD_IMAGE_ACCEPT } from '@dhiyora/validation';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  cn,
  ErrorState,
  Label,
  LoadingState,
  Modal,
  Switch,
  toast,
} from '@dhiyora/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type Konva from 'konva';
import {
  ArrowUpRightIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleIcon,
  DownloadIcon,
  EraserIcon,
  EyeOffIcon,
  HistoryIcon,
  ImageIcon,
  MinusIcon,
  MousePointer2Icon,
  PencilIcon,
  PlusIcon,
  PresentationIcon,
  Redo2Icon,
  SaveIcon,
  SquareIcon,
  Trash2Icon,
  TypeIcon,
  Undo2Icon,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError } from '@/lib/api/client';
import {
  fetchWhiteboard,
  fetchWhiteboardCopies,
  liveKeys,
  restoreWhiteboardCopy,
  saveWhiteboardCopy,
  sendWhiteboardUpdate,
  setStudentsCanDraw,
  uploadWhiteboardImage,
} from '@/lib/api/live';
import {
  addItem,
  addPage,
  BOARD_HEIGHT,
  BOARD_WIDTH,
  type BoardTool,
  boardSummary,
  clearPage,
  currentPage,
  deleteItems,
  type DrawingRights,
  exportName,
  goToPage,
  INK_COLOURS,
  isOpen,
  itemsOn,
  mayChange,
  pageIds,
  setOpen,
  STROKE_SIZES,
  studentMayDraw,
  TEXT_MAX_LENGTH,
  textSizeFor,
} from '@/lib/whiteboard';
import { WhiteboardSync } from '@/lib/whiteboard-sync';
import { errorText } from '../classes/shared';

// Konva needs the browser's canvas: never rendered on the server.
const WhiteboardCanvas = dynamic(() => import('./whiteboard-canvas'), {
  ssr: false,
  loading: () => <div className="aspect-video w-full animate-pulse rounded-md bg-muted" />,
});

/** What the classroom page passes on from the LiveKit room. */
export interface WhiteboardRoomListener {
  event(event: WhiteboardEvent): void;
  reconnected(): void;
}

export type SubscribeWhiteboard = (listener: WhiteboardRoomListener) => () => void;

const TOOLS: { tool: BoardTool; label: string; icon: ReactNode }[] = [
  { tool: 'select', label: 'Select and move', icon: <MousePointer2Icon aria-hidden /> },
  { tool: 'pen', label: 'Pen', icon: <PencilIcon aria-hidden /> },
  { tool: 'eraser', label: 'Eraser', icon: <EraserIcon aria-hidden /> },
  { tool: 'text', label: 'Text', icon: <TypeIcon aria-hidden /> },
  { tool: 'rect', label: 'Rectangle', icon: <SquareIcon aria-hidden /> },
  { tool: 'ellipse', label: 'Ellipse', icon: <CircleIcon aria-hidden /> },
  { tool: 'line', label: 'Line', icon: <MinusIcon aria-hidden /> },
  { tool: 'arrow', label: 'Arrow', icon: <ArrowUpRightIcon aria-hidden /> },
];

/**
 * The live class whiteboard (Phase 2.8, Sprint 17, ADR 0020). During the class the teacher shows
 * it to everyone and moves between pages; students follow. Afterwards it can be looked through
 * and exported. The server checks every change (D3, D4); this page only hides what it would
 * refuse.
 */
export function ClassroomWhiteboard({
  sessionId,
  title,
  role,
  mine,
  live,
  subscribe,
}: {
  sessionId: string;
  title: string;
  role: 'teacher' | 'student';
  /** A student's own controls (Sprint 16), including whether the teacher lets them draw. */
  mine: LiveMyControls | null;
  /** In the live room (false: after the class, read-only). */
  live: boolean;
  subscribe?: SubscribeWhiteboard;
}) {
  const [sync, setSync] = useState<WhiteboardSync | null>(null);
  const [server, setServer] = useState<WhiteboardState | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [, setVersion] = useState(0);

  useEffect(() => {
    let frame = 0;
    const next = new WhiteboardSync(
      {
        load: (since) => fetchWhiteboard(sessionId, since),
        send: (epoch, update) => sendWhiteboardUpdate(sessionId, epoch, update),
      },
      {
        // Many changes arrive while someone draws: the page redraws once per frame.
        changed: () => {
          if (frame) return;
          frame = requestAnimationFrame(() => {
            frame = 0;
            setVersion((v) => v + 1);
          });
        },
        state: (state) => setServer(state),
        refused: (message) => toast.error(message),
      },
    );
    next
      .start()
      .then(() => setSync(next))
      .catch(() => setFailed(true));
    return () => {
      cancelAnimationFrame(frame);
      next.destroy();
      setSync(null);
    };
  }, [sessionId, attempt]);

  // Room events and reconnections (the classroom page passes them on).
  useEffect(() => {
    if (!sync || !subscribe) return;
    return subscribe({
      event: (event) => {
        if (event.type === 'settings') {
          setServer((s) => (s ? { ...s, studentsCanDraw: event.studentsCanDraw } : s));
        }
        sync.receive(event);
      },
      reconnected: () => sync.reconnected(),
    });
  }, [sync, subscribe]);

  if (failed) {
    return (
      <Card>
        <CardContent className="py-6">
          <ErrorState
            title="Couldn’t load the whiteboard"
            onRetry={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          />
        </CardContent>
      </Card>
    );
  }
  if (!sync || !server) {
    return live && role === 'teacher' ? <LoadingState label="Loading the whiteboard…" /> : null;
  }
  return (
    <Board
      sync={sync}
      server={server}
      sessionId={sessionId}
      title={title}
      role={role}
      mine={mine}
      live={live}
    />
  );
}

function Board({
  sync,
  server,
  sessionId,
  title,
  role,
  mine,
  live,
}: {
  sync: WhiteboardSync;
  server: WhiteboardState;
  sessionId: string;
  title: string;
  role: 'teacher' | 'student';
  mine: LiveMyControls | null;
  live: boolean;
}) {
  const doc = sync.doc;
  const summaryId = useId();
  const stageRef = useRef<Konva.Stage | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [width, setWidth] = useState(0);
  const [tool, setTool] = useState<BoardTool>('pen');
  const [color, setColor] = useState<string>(INK_COLOURS[0].value);
  const [size, setSize] = useState<number>(STROKE_SIZES[0].value);
  const [chosen, setSelected] = useState<string | null>(null);
  const [text, setText] = useState<{ x: number; y: number; value: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  // After the class, pages are looked through here, not for everyone.
  const [viewPage, setViewPage] = useState<string | null>(null);

  const manage = server.canManage && live;
  const rights: DrawingRights = useMemo(
    () => ({
      manage,
      draw:
        live &&
        (manage ||
          (role === 'student' && studentMayDraw(server.live, server.studentsCanDraw, mine))),
      own: new Set([...server.myClientIds, doc.clientID]),
    }),
    [manage, live, role, server, mine, doc],
  );

  const pages = pageIds(doc);
  const shared = currentPage(doc);
  const page = live ? shared : viewPage && pages.includes(viewPage) ? viewPage : (pages[0] ?? null);
  const items = itemsOn(doc, page);
  const open = isOpen(doc);
  const summary = boardSummary(doc, page);
  // A drawing someone else erased is no longer selected.
  const selected = chosen && items.some((i) => i.id === chosen) ? chosen : null;

  // The canvas follows the card's width.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [open, page]);

  const onStage = useCallback((stage: Konva.Stage | null) => {
    stageRef.current = stage;
  }, []);

  if (live && !open) {
    // The teacher shows the board; until then students see nothing of it.
    if (!manage) return null;
    return (
      <div className="flex flex-wrap items-center gap-2" data-testid="whiteboard-closed">
        <Button variant="outline" onClick={() => setOpen(doc, true)}>
          <PresentationIcon aria-hidden /> Show whiteboard
        </Button>
      </div>
    );
  }
  if (!live && pages.length === 0) return null;

  const pageIndex = page ? pages.indexOf(page) : -1;
  const goTo = (index: number) => {
    const target = pages[index];
    if (!target) return;
    setSelected(null);
    if (live) goToPage(doc, target);
    else setViewPage(target);
  };

  const commitText = () => {
    if (!text || !page) return;
    const value = text.value.trim();
    setText(null);
    if (!value) return;
    sync.undo.stopCapturing();
    addItem(doc, page, {
      type: 'text',
      x: text.x,
      y: text.y,
      text: value,
      color,
      size: textSizeFor(size),
    });
  };

  const clear = () => {
    if (!page) return;
    sync.undo.stopCapturing();
    const count = clearPage(doc, page, (item) => mayChange(rights, item));
    if (count > 0)
      toast.info(manage ? 'Page cleared. Undo brings it back.' : 'Your drawings were cleared.');
  };

  const exportPage = () => {
    const stage = stageRef.current;
    if (!stage || !page) return;
    setSelected(null);
    // Full size, whatever the screen size.
    requestAnimationFrame(() => {
      const url = stage.toDataURL({
        mimeType: 'image/png',
        pixelRatio: BOARD_WIDTH / stage.width(),
      });
      const link = document.createElement('a');
      link.href = url;
      link.download = exportName(title, pageIndex + 1);
      document.body.append(link);
      link.click();
      link.remove();
    });
  };

  const chooseImage = async (file: File | undefined) => {
    if (!file || !page) return;
    const problem = checkWhiteboardImage(file);
    if (problem) {
      toast.error(problem);
      return;
    }
    setUploading(true);
    try {
      const image = await uploadWhiteboardImage(sessionId, file, () => undefined).promise;
      const natural = await imageSize(image.url);
      const fit = Math.min(1, 800 / natural.width, 600 / natural.height);
      const w = Math.round(natural.width * fit);
      const h = Math.round(natural.height * fit);
      sync.undo.stopCapturing();
      addItem(doc, page, {
        type: 'image',
        x: (BOARD_WIDTH - w) / 2,
        y: (BOARD_HEIGHT - h) / 2,
        w,
        h,
        color,
        size,
        fileId: image.fileId,
      });
      setTool('select');
    } catch (error) {
      toast.error(error instanceof ApiError ? errorText(error) : 'Couldn’t add the image.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!rights.draw || e.target instanceof HTMLInputElement) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) sync.undo.redo();
      else sync.undo.undo();
    } else if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      sync.undo.redo();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected && page) {
      e.preventDefault();
      sync.undo.stopCapturing();
      deleteItems(doc, page, [selected]);
      setSelected(null);
    }
  };

  const refusal =
    live && !rights.draw && role === 'student'
      ? mine?.blocked
        ? null
        : 'The teacher hasn’t let you draw on the whiteboard.'
      : null;

  return (
    <Card data-testid="whiteboard">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <CardTitle>
            <h2 className="inline-flex items-center gap-2">
              <PresentationIcon aria-hidden className="size-4" /> Whiteboard
            </h2>
          </CardTitle>
          <CardDescription>
            {!live
              ? 'The whiteboard from this class, kept for later.'
              : (refusal ??
                (manage
                  ? 'Everyone in the class sees this page.'
                  : 'You can draw on the whiteboard.'))}
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {manage && <EveryoneCanDraw sessionId={sessionId} enabled={server.studentsCanDraw} />}
          {manage && <Copies sessionId={sessionId} />}
          <Button variant="outline" size="sm" onClick={exportPage} disabled={!page}>
            <DownloadIcon aria-hidden /> Export PNG
          </Button>
          {manage && (
            <Button variant="outline" size="sm" onClick={() => setOpen(doc, false)}>
              <EyeOffIcon aria-hidden /> Hide whiteboard
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3" onKeyDown={onKeyDown}>
        {rights.draw && (
          <div
            className="flex flex-wrap items-center gap-x-4 gap-y-2"
            role="toolbar"
            aria-label="Whiteboard tools"
          >
            <div className="flex flex-wrap gap-1" role="group" aria-label="Tool">
              {TOOLS.map((t) => (
                <Button
                  key={t.tool}
                  size="icon-sm"
                  variant={tool === t.tool ? 'default' : 'ghost'}
                  aria-label={t.label}
                  aria-pressed={tool === t.tool}
                  title={t.label}
                  onClick={() => {
                    setTool(t.tool);
                    if (t.tool !== 'select') setSelected(null);
                  }}
                >
                  {t.icon}
                </Button>
              ))}
              {manage && (
                <>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Add an image"
                    title="Add an image"
                    disabled={uploading}
                    onClick={() => fileRef.current?.click()}
                  >
                    <ImageIcon aria-hidden />
                  </Button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept={WHITEBOARD_IMAGE_ACCEPT}
                    className="sr-only"
                    tabIndex={-1}
                    aria-hidden
                    data-testid="whiteboard-image-input"
                    onChange={(e) => void chooseImage(e.target.files?.[0])}
                  />
                </>
              )}
            </div>
            <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Colour">
              {INK_COLOURS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  role="radio"
                  aria-checked={color === c.value}
                  aria-label={c.name}
                  title={c.name}
                  onClick={() => setColor(c.value)}
                  className={cn(
                    'size-6 rounded-full border border-border outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring',
                    color === c.value && 'ring-2 ring-ring ring-offset-2 ring-offset-background',
                  )}
                  style={{ backgroundColor: c.value }}
                />
              ))}
            </div>
            <div className="flex gap-1" role="radiogroup" aria-label="Line width">
              {STROKE_SIZES.map((s) => (
                <Button
                  key={s.value}
                  size="sm"
                  role="radio"
                  aria-checked={size === s.value}
                  variant={size === s.value ? 'secondary' : 'ghost'}
                  onClick={() => setSize(s.value)}
                >
                  {s.name}
                </Button>
              ))}
            </div>
            <div className="flex gap-1">
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Undo"
                title="Undo"
                onClick={() => sync.undo.undo()}
              >
                <Undo2Icon aria-hidden />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Redo"
                title="Redo"
                onClick={() => sync.undo.redo()}
              >
                <Redo2Icon aria-hidden />
              </Button>
              <Button size="sm" variant="ghost" onClick={clear}>
                <Trash2Icon aria-hidden /> {manage ? 'Clear page' : 'Clear my drawings'}
              </Button>
            </div>
          </div>
        )}
        <div
          ref={boxRef}
          className="relative w-full overflow-hidden rounded-md border border-border bg-white"
          role="img"
          aria-label="Whiteboard"
          aria-describedby={summaryId}
          data-testid="whiteboard-canvas"
          data-tool={tool}
        >
          {width > 0 && page && (
            <WhiteboardCanvas
              doc={doc}
              pageId={page}
              items={items}
              tool={tool}
              color={color}
              size={size}
              rights={rights}
              width={width}
              imageUrl={(fileId) =>
                `/api/live-sessions/${encodeURIComponent(sessionId)}/whiteboard/images/${encodeURIComponent(fileId)}`
              }
              onBeginChange={() => sync.undo.stopCapturing()}
              onTextAt={(x, y) => setText({ x, y, value: '' })}
              onStage={onStage}
              selected={selected}
              onSelect={setSelected}
            />
          )}
          {text && width > 0 && (
            <input
              autoFocus
              aria-label="Text on the whiteboard"
              maxLength={TEXT_MAX_LENGTH}
              value={text.value}
              onChange={(e) => setText({ ...text, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitText();
                if (e.key === 'Escape') setText(null);
              }}
              onBlur={commitText}
              className="absolute min-w-40 rounded border border-primary bg-background px-1 text-foreground shadow-sm"
              style={{
                left: (text.x * width) / BOARD_WIDTH,
                top: (text.y * width) / BOARD_WIDTH,
                fontSize: Math.max(14, (textSizeFor(size) * width) / BOARD_WIDTH),
                color,
              }}
              data-testid="whiteboard-text-input"
            />
          )}
        </div>
        <p id={summaryId} className="sr-only" data-testid="whiteboard-summary">
          {summary}
        </p>
        <div className="flex flex-wrap items-center gap-2" data-testid="whiteboard-pages">
          {(manage || !live) && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Previous page"
              disabled={pageIndex <= 0}
              onClick={() => goTo(pageIndex - 1)}
            >
              <ChevronLeftIcon aria-hidden />
            </Button>
          )}
          <span className="text-sm text-muted-foreground" data-testid="whiteboard-page">
            Page {pageIndex + 1} of {pages.length}
          </span>
          {(manage || !live) && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Next page"
              disabled={pageIndex >= pages.length - 1}
              onClick={() => goTo(pageIndex + 1)}
            >
              <ChevronRightIcon aria-hidden />
            </Button>
          )}
          {manage && (
            <Button size="sm" variant="ghost" onClick={() => addPage(doc)}>
              <PlusIcon aria-hidden /> Add page
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/** D3: the teacher lets every student draw (or only those allowed one by one). */
function EveryoneCanDraw({ sessionId, enabled }: { sessionId: string; enabled: boolean }) {
  const id = useId();
  const toggle = useMutation({
    mutationFn: (on: boolean) => setStudentsCanDraw(sessionId, on),
    onError: (error) =>
      toast.error(error instanceof ApiError ? errorText(error) : 'Couldn’t change it.'),
  });
  return (
    <div className="flex items-center gap-2">
      <Switch
        id={id}
        checked={toggle.isPending ? toggle.variables : enabled}
        disabled={toggle.isPending}
        onCheckedChange={(on) => toggle.mutate(on)}
        data-testid="whiteboard-everyone-switch"
      />
      <Label htmlFor={id}>Everyone can draw</Label>
    </div>
  );
}

/** S17-3: "Save a copy", and bringing back an earlier one (the teacher only). */
function Copies({ sessionId }: { sessionId: string }) {
  const queryClient = useQueryClient();
  const [open, setOpenDialog] = useState(false);
  const copies = useQuery({
    queryKey: liveKeys.whiteboardCopies(sessionId),
    queryFn: () => fetchWhiteboardCopies(sessionId),
    enabled: open,
  });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: liveKeys.whiteboardCopies(sessionId) });
  const save = useMutation({
    mutationFn: () => saveWhiteboardCopy(sessionId),
    onSuccess: () => {
      toast.success('A copy of the whiteboard was saved.');
      void refresh();
    },
    onError: (error) =>
      toast.error(error instanceof ApiError ? errorText(error) : 'Couldn’t save a copy.'),
  });
  const restore = useMutation({
    mutationFn: (snapshotId: string) => restoreWhiteboardCopy(sessionId, snapshotId),
    onSuccess: () => {
      toast.success(
        'The saved copy is back on the whiteboard. The board as it was is kept as a copy.',
      );
      setOpenDialog(false);
      void refresh();
    },
    onError: (error) =>
      toast.error(error instanceof ApiError ? errorText(error) : 'Couldn’t bring back the copy.'),
  });
  const time = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
  return (
    <>
      <Button variant="outline" size="sm" disabled={save.isPending} onClick={() => save.mutate()}>
        <SaveIcon aria-hidden /> Save a copy
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpenDialog}
        trigger={
          <Button variant="outline" size="sm">
            <HistoryIcon aria-hidden /> Saved copies
          </Button>
        }
        title="Saved copies"
        description="Bring back a copy to show it to everyone. The board as it is now is saved first."
      >
        {copies.isPending ? (
          <LoadingState label="Loading copies…" />
        ) : copies.isError ? (
          <ErrorState onRetry={() => void copies.refetch()} />
        ) : copies.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">No copies yet. Use “Save a copy”.</p>
        ) : (
          <ul className="max-h-80 space-y-2 overflow-y-auto" data-testid="whiteboard-copies">
            {copies.data.map((copy) => (
              <li key={copy.id} className="flex items-center justify-between gap-3">
                <span className="text-sm">
                  {time.format(new Date(copy.createdAt))} ·{' '}
                  {copy.automatic
                    ? 'Saved when the class ended'
                    : `Saved by ${copy.createdByName ?? 'the teacher'}`}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={restore.isPending}
                  onClick={() => restore.mutate(copy.id)}
                >
                  Bring back
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}

function imageSize(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () =>
      resolve({ width: img.naturalWidth || 400, height: img.naturalHeight || 300 });
    img.onerror = () => reject(new Error('The image could not be loaded'));
    img.src = url;
  });
}
