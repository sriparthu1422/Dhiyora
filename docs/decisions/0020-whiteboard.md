# 0020 — Live class whiteboard

- **Status:** Accepted (Sprint 17 plan, items S17-1 to S17-9, decisions D1 to D8 and the new
  dependencies in D2 approved by the owner on 2026-12-06)
- **Date:** 2026-12-06
- **Source:** Phase 2.8 (`.claude/rules/layer2-classroom.md`), acceptance tests WB-01 to WB-05
  (`.claude/rules/testing.md`), ADRs 0016 to 0019.

## D2: Konva and Yjs (new dependencies)

The plan names "Konva.js for rendering; Yjs for collaborative state synchronization (no custom
conflict-resolution engine)". Added with the owner's approval:

| Package       | Where      | Why                                                    |
| ------------- | ---------- | ------------------------------------------------------ |
| `konva`       | `apps/web` | Draws the board on a canvas                            |
| `react-konva` | `apps/web` | Konva as React components                              |
| `yjs`         | web, API   | The shared board document; the API checks every change |

They bring `lib0` (Yjs) and `its-fine`, `react-reconciler` and `scheduler` (react-konva). Konva is
loaded only on live class pages, in the browser (`next/dynamic`, `ssr: false`).

## D1: changes go through the API, and LiveKit carries them

No WebSocket gateway (and no `y-websocket` server). Each browser sends its Yjs changes, batched
every 100 ms, to `POST /api/live-sessions/:id/whiteboard/updates` as raw bytes
(`application/x-dhiyora-whiteboard-update`). The API:

1. checks access (the session's own check, `LiveSessionsService.view`) and that the class is live;
2. applies the change to the board and refuses it if it breaks a rule (below);
3. saves it (`WhiteboardUpdate`, numbered per board, under a row lock);
4. sends it into the LiveKit room on the topic `dhiyora.whiteboard` (inline up to about 9 KB; larger
   changes are announced as `fetch` and read from the API).

Students' room passes still can't send data, so nothing reaches other browsers without the API's
check. Browsers accept whiteboard messages only from the server. After a reconnect, a reload, or a
change they can't apply yet, they ask for what they miss (`GET …/whiteboard?since=<state vector>`)
— WB-05. If LiveKit can't be reached, the change is still saved and others get it when they catch up.

Saved changes are folded into the board (`WhiteboardDocument.state`) after 200 changes or 512 KB,
and when the class ends. The API keeps up to 16 boards in memory, checked against the saved
version.

## The board document

- `pages`: the page order. `view`: whether the board is shown and the teacher's page. Both only the
  teacher changes (D5).
- `content`: for each page, its items (pen strokes, lines, arrows, rectangles, ellipses, text,
  images), each a Yjs map with its position, size, points, colour, width, text or image.

## D3, D4: who may draw (server-enforced)

- The class's teacher always draws while the class is live. School administrators may look (read
  only). After the class the board is read only for everyone.
- D3: a student draws only if the teacher allows it for them ("Can draw on the whiteboard",
  `LiveSessionParticipant.whiteboardAllowed`) or for everyone ("Everyone can draw",
  `LiveSession.studentsCanDraw`). Both are off by default. A student who is removed or no longer
  enrolled can't draw (INT-10).
- D4: students change only their own items. The API finds every item a change touches (new items,
  changes inside items, deletions) and refuses the whole change (`403`) if a student touches the
  pages, the view, or an item someone else made. Each Yjs client ID belongs to the first account that
  writes with it (`WhiteboardClient`), so a student can't pretend to be the teacher's browser.
- The page hides the tools to match, but the server decides.

## D5: one board per session, with pages

The teacher adds pages and turns them; students follow the teacher's page. Undo and redo undo only
your own drawing (Yjs `UndoManager`), never page turns.

## D6: tools and colours

Pen, object eraser (removes whole items), text, rectangle, ellipse, line, arrow, image, select and
move (and resize shapes and images), undo, redo, clear the page (students: clear their own items),
and PNG export of the page. Ink: black, white, the five brand colours (indigo, violet, sky blue,
lavender, mint), and red, orange and green, which a whiteboard needs for marking; three widths.

## D7: images

PNG, JPEG or WebP, up to 5 MB, uploaded by whoever may draw (`POST …/whiteboard/images`), checked by
type and content, stored like other files (`File`, purpose `WHITEBOARD_IMAGE`) and served only
through the API (`GET …/whiteboard/images/:fileId`, same-origin) to people who can see a session of
that class. Another school's or another class's image, or a study material, is `404`.

## Saved copies (S17-3)

"Save a copy" stores the whole board as a `WhiteboardSnapshot` (up to 50 per board). "Bring back"
first saves the current board, then replaces it with the copy for everyone: the board's `epoch`
goes up, browsers on the old one are told to load it again (`409` for late changes). The board is
saved automatically when the class ends (`LiveSessionEnded`), and stays readable afterwards.

## Limits

- One change: 256 KB; one board: 10 MB (`413`).
- Changes: 900 a minute per account. This route skips the per-address limit, because a class shares
  one school network; saving and bringing back copies: 10 a minute; images: 30 a minute (the
  usual upload limit).
- Audited: "Everyone can draw" (`live.whiteboard.settings`), saving and bringing back copies
  (`live.whiteboard.save`, `live.whiteboard.restore`). Each drawing is not audited.

## Not in this sprint

PDF pages on the board (Sprint 18). The administrator pages don't show the board yet (the API lets
them read it). The board isn't shown to students who missed the class outside the live class page.

## Tests

- **API unit** (`apps/api/src/live/whiteboard-check.spec.ts`, 23 tests): the change check — new,
  changed and deleted items, nested changes, pages and view, client IDs in later changes, out of
  order changes, folding and catching up.
- **API integration** (`apps/api/test/live/whiteboard.e2e-spec.ts`, 23 tests): WB-01, WB-02, D3 per
  student and for everyone, D4 (erasing someone else's, reusing their client ID), teacher-only pages,
  administrators read only, live only, bad and too large changes, other schools and outsiders, INT-10,
  removed students, WB-05 catching up, copies and bringing back, saving at the end, images.
- **Web unit** (`apps/web/lib/whiteboard.spec.ts`, 14 tests): the board model, permissions, the
  summary, and the sync engine against a fake server (batching, retries, catching up, reloads).
- **Playwright** (`apps/web/e2e/whiteboard.spec.ts`, 2 tests, real LiveKit): WB-01 to WB-05 —
  drawing seen by the other page, undo and redo, drawing together, text and shapes, pages, reload,
  export; images, saved copies, and the read-only board after the class.
