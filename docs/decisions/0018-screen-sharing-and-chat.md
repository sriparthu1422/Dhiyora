# 0018 — Screen sharing and classroom chat

- **Status:** Accepted (Sprint 15 plan, items S15-1 to S15-7 and decisions D1 to D6 approved by the
  owner on 2026-12-06)
- **Date:** 2026-12-06
- **Source:** Phases 2.5 and 2.6 (`.claude/rules/layer2-classroom.md`), acceptance tests LIVE-07,
  CHAT-01 and CHAT-02 (`.claude/rules/testing.md`), ADRs 0016 and 0017.

## S15-1, D5: screen sharing

- Only the class's teacher shares (D5). The teacher's room pass already allows a screen and its
  sound; students' passes do not, so LiveKit refuses a student's screen even if a page tried. Letting
  the teacher allow a student to share is Sprint 16.
- The browser's own picker offers the whole screen, a window or a tab, and the tab's sound. The
  Dhiyora tab itself is left out of the list (`selfBrowserSurface: 'exclude'`) to avoid a mirror of
  the classroom.
- Sent at up to 1080p, 15 frames a second, marked as detailed content so text stays sharp.
- While someone shares, the screen fills the main area and the video tiles become smaller below it.
  "Stop sharing", or the browser's own stop button, ends it.
- Phones and tablets can't share a screen (no `getDisplayMedia`); they show "Screen sharing needs a
  computer." Closing the picker without choosing is not reported as an error.

## S15-2 to S15-6, D1: classroom chat

**D1 — how messages travel.** The owner chose this over a NestJS WebSocket server:

1. The browser sends the message to the API (`POST /api/live-sessions/:id/messages`).
2. The API runs the session's own access checks, validates it, and saves it in PostgreSQL
   (`ClassroomMessage`).
3. The API sends it into the class's LiveKit room as a reliable data message on the topic
   `dhiyora.chat` (`LiveMedia.sendToRoom`).
4. Browsers apply chat events only when they come from the server (no participant). Students' room
   passes can't send data at all; the teacher's can, but a teacher's page can't fake chat either.
5. After a reload or reconnect, the page reads the saved history (`GET …/messages`): CHAT-02.

This meets the rule that chat is "backed by persistent messages in PostgreSQL" and never held only in
connection memory. It uses LiveKit's connection, which every person in the class already has,
instead of a second WebSocket connection. So there are no new dependencies, and sign-in, CSRF, rate
limits and audit work as for every other request. If LiveKit can't be reached, the message is still
saved, and others see it when their page reads the history.

**D2 — who reads.** Exactly the people who can see the session: the class's teacher and its actively
enrolled students during and after the class, and school administrators read-only (`403` when they
write). Anyone else gets `404`. A student removed from the class loses access at once (INT-10).

**D3 — message rules.**

- Plain text, 1–1,000 characters after trimming. Control characters other than new lines are removed.
- Always shown as text. HTML is never rendered, and web links are not clickable.
- At most 20 messages a minute per person (per account).
- Class-wide only: no private messages.
- The latest 500 messages are returned, oldest first.

**D4 — moderation.**

- The teacher removes any message. It keeps its place, shown as "Removed by the teacher"; the API
  stops returning its text, and the row stays for the school. Audited as `live.chat.remove`.
- The teacher switches student chat off or on (`LiveSession.studentChatEnabled`, migration
  `20261214090000_classroom_chat`), while the class is scheduled or live. Audited as
  `live.chat.settings`. The teacher can always write while live.
- Muting one student is Sprint 16.

**The chat panel.**

- It sits beside the video on wide screens and below it on phones, where a Chat button shows how
  many new messages arrived.
- Enter sends and Shift+Enter starts a new line. A counter appears near the limit.
- After the class, the ended page shows the chat read-only.

## Security

- Every chat request uses the session's access check, the CSRF check and the per-account rate limit.
- Messages are school-scoped and tied to their session; a message of another session is `404`.
- Chat events from the room are read only in the three shapes the API sends, and only from the
  server.
- Screen sharing stays teacher-only, enforced by LiveKit from the room pass.

## Tests

- **API integration** (`apps/api/test/live/live-chat.e2e-spec.ts`, 12 tests):
  - CHAT-01 and CHAT-02, and what is sent into the room;
  - HTML kept as text, length rules, chat only while live, LiveKit unreachable;
  - the rate limit; outsiders and other schools (`404`); administrators read-only; INT-10;
  - removal (audited, idempotent, this session only); student chat off and on (audited); no
    change after the class.
- **Unit:**
  - `packages/validation` message rules;
  - `apps/web/lib/live-chat.spec.ts`: merging, reading room events, applying them, screen sharing
    on computers only.
- **Playwright** (`apps/web/e2e/screen-share-chat.spec.ts`), with the real LiveKit server:
  - LIVE-07: the teacher shares a screen and the student sees it playing, then it stops; students
    have no share button;
  - CHAT-01, CHAT-02 (reload), HTML shown as text, removing a message, student chat off and on, and
    reading the chat after the class.
  - The teacher's page gets a moving test pattern in place of a real screen, because the CI
    machine (Linux, no display) has none to capture. The browser's own picker is not tested;
    everything after it is.
