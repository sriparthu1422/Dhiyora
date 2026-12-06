# 0016 — Live classes with LiveKit

- **Status:** Accepted (Sprint 13 plan, items S13-1 to S13-8 and decisions S13-D1 to S13-D6 approved
  by the owner on 2026-12-06)
- **Date:** 2026-12-06
- **Source:** Phases 2.1–2.3 (`.claude/rules/layer2-classroom.md`), the cross-layer join checks in
  `.claude/rules/architecture.md`, and `.claude/rules/security.md` (LiveKit secrets).

Sprint 13 is the first Layer 2 sprint. Teachers schedule, start and end live classes of an existing
Dhiyora class. Enrolled students join a LiveKit room once the class is live. Camera, microphone and
screen sharing come in Sprints 14–15. In this sprint the room shows who is connected.

## S13-D1: dependencies

| Dependency               | Where               | Version  | Why                                                                     |
| ------------------------ | ------------------- | -------- | ----------------------------------------------------------------------- |
| `livekit-server-sdk`     | `apps/api`          | 2.20.1   | Room passes (access tokens), opening and closing rooms, signed webhooks |
| `livekit-client`         | `apps/web`          | 2.26.2   | Connecting the browser to the room                                      |
| `livekit/livekit-server` | Docker (dev and CI) | v1.13.11 | A local LiveKit server for development and end-to-end tests             |

`@livekit/components-react` is **not** used. The room screens are built from our own design system.

The API reaches LiveKit only through the `LiveMedia` interface (`apps/api/src/live/live-media.ts`).
`LiveKitMedia` is the real implementation, and the integration tests replace it with a fake that
records calls (`apps/api/test/live-media.ts`). Production hosting of LiveKit (LiveKit Cloud or our
own servers, TURN) is decided in Sprint 23.

## S13-1, S13-D2: the classroom data model

All eight Layer 2 tables are created now (migration `20261213090000_classroom_model`), so later
sprints add behaviour rather than reshape the schema:

| Table                    | Used from | Holds                                                                         |
| ------------------------ | --------- | ----------------------------------------------------------------------------- |
| `LiveSession`            | Sprint 13 | Class, school, host teacher, title, times, status, room name, end reason      |
| `LiveSessionParticipant` | Sprint 13 | Per person: role, first join, joins, seconds in the room, removal             |
| `LiveSessionEvent`       | Sprint 13 | Scheduled, changed, started, ended, joined, left, removed (with LiveKit's ID) |
| `ClassroomMessage`       | Sprint 15 | Chat history (persisted, not only in WebSocket memory)                        |
| `WhiteboardDocument`     | Sprint 17 | The Yjs document of a session                                                 |
| `WhiteboardSnapshot`     | Sprint 17 | Saved whiteboard states                                                       |
| `Recording`              | Sprint 19 | Storage key, duration, status, visibility (the shape in `ai-restrictions.md`) |
| `RecordingAccess`        | Sprint 19 | Who may watch a restricted recording                                          |

Every table carries `schoolId`, with composite foreign keys `[id, schoolId]` (ADR 0004), so a live
session can only belong to a class, teacher and people of its own school. A partial unique index
(`LiveSession_one_live_per_class_key`, where status is `LIVE`) allows one live session per class at
a time. Each session has a unique room name, `dhiyora-<session id>`.

## S13-3, S13-D3: timing rules

| Rule                                                | Enforced by                                                         |
| --------------------------------------------------- | ------------------------------------------------------------------- |
| A class cannot be scheduled in the past             | API (`400`), with one minute's grace for time spent on the form     |
| Length 5–240 minutes                                | Zod schema (`400`)                                                  |
| The teacher can start it from 15 minutes before     | API (`409` before then, and after the scheduled end has passed)     |
| Students join only while it is live                 | API (`409` otherwise)                                               |
| It ends 10 minutes after the room is left empty     | LiveKit (`empty_timeout`/`departure_timeout` 600 s) and the webhook |
| It can be changed or cancelled only while scheduled | API (`409` once live, ended or cancelled)                           |
| An archived class is read-only                      | API (`409`)                                                         |

A scheduled class that was never started shows as "Not held" after its scheduled end. Rooms are
not created automatically (`auto_create: false`): the API opens the room when the teacher starts the
class and closes it when the teacher ends it, which disconnects everyone.

## S13-4, S13-D4: who may do what

| Who                      | Can                                                   |
| ------------------------ | ----------------------------------------------------- |
| The class's teacher      | Schedule, change, cancel, start, end, join as host    |
| School administrators    | See the class's sessions and participants; never join |
| Active enrolled students | See their classes' sessions; join while live          |
| Anyone else              | Nothing: the session is `404`, as if it did not exist |

Two new permissions: `live.manage` (TEACHER) and `live.join` (STUDENT).

**Joining** (`POST /api/live-sessions/:id/join`) runs the six checks from `architecture.md`, in
order. Only then is a room pass issued:

1. The person is signed in (session guard; suspended accounts are signed out).
2. The person belongs to Dhiyora with a role in the class's school.
3. The person is the class's teacher, or a student actively enrolled in it.
4. The live session belongs to that class.
5. The session is live (`409` otherwise).
6. The person may take part: administrators are refused, and the class must not be archived.

The pass is a LiveKit token for that one room, valid for 10 minutes for connecting. Its identity is
the Dhiyora user ID. It grants the least the person needs:

- teacher: publish camera, microphone and screen share, publish data, subscribe;
- student: publish camera and microphone, subscribe.

Neither ever gets `roomAdmin`, room creation, room listing or recording rights. Joining is limited
to 30 requests a minute per account (ADR 0015). The LiveKit API secret stays on the server; the
browser receives only the pass and the public WebSocket URL.

## S13-5: the signed webhook

LiveKit calls `POST /api/live/webhook` when someone joins or leaves and when a room closes.

- The route is public and exempt from the CSRF check (`@SignedWebhook()`), because LiveKit is not a
  browser. Instead, every request must carry LiveKit's signature, which is checked against the exact
  body (read as text for `application/webhook+json`). An unsigned or altered request gets `401`.
- Each event is stored once: `LiveSessionEvent.externalId` is unique, so a resent event changes
  nothing.
- Joins and leaves keep each person's time in the room (`totalSeconds`, `joinCount`). A second tab
  replaces the earlier connection without counting the time twice. Live attendance (INT-09, Sprint 20) will read these records.
- When the room closes because it stayed empty, the session ends with reason `ROOM_EMPTY`.
- **Every join is checked again.** A pass stays usable for up to 10 minutes, and LiveKit renews it
  for people who are connected. If LiveKit reports a join from someone who is suspended, or from a
  student who is no longer actively enrolled, the API removes them from the room and records
  `PARTICIPANT_REMOVED` (reason `NO_ACCESS`) instead of counting them as present.

## Losing access during a live class (INT-10, INT-11)

A new domain event, `AccessRevoked`, is published when:

- a student is removed from a class;
- an account is suspended;
- a teacher or student role is removed from someone in a school.

The live module then removes that person from every live room they may no longer be in, and marks
them removed. New passes are refused by the join checks.

## S13-D5: notifications

| Notification type        | Sent to                    | When                                              |
| ------------------------ | -------------------------- | ------------------------------------------------- |
| `CLASS_SCHEDULE_CHANGED` | Active students of a class | A live class is scheduled, moved or cancelled     |
| `LIVE_CLASS_STARTING`    | Active students of a class | The teacher starts it ("Join now", with the link) |

They are sent by the existing BullMQ jobs (ADR 0012), from the domain events
`LiveSessionScheduleChanged` and `LiveSessionStarted`. `LiveSessionEnded` is also published for
later sprints (recordings, attendance).

## Audit

Scheduling, changing, cancelling, starting and ending are written to the audit log (`live.*`
actions), with the session, class and school.

## Settings

| Variable              | Example                        | Notes                                                     |
| --------------------- | ------------------------------ | --------------------------------------------------------- |
| `LIVEKIT_URL`         | `http://localhost:7880`        | API → LiveKit (http/https)                                |
| `LIVEKIT_PUBLIC_URL`  | `ws://localhost:7880`          | Browser → LiveKit (ws/wss); defaults to `LIVEKIT_URL`     |
| `LIVEKIT_API_KEY`     | `dhiyora-dev`                  | At least 3 characters                                     |
| `LIVEKIT_API_SECRET`  | (local value in `.env`)        | At least 32 characters; server only, never in the browser |
| `LIVEKIT_WEBHOOK_URL` | `http://host.docker.internal…` | Where the Docker LiveKit sends its webhook (Compose only) |

The URL, key and secret are set together or not at all. Without them, the API starts normally and
the live class pages say "Live classes are not set up on this server yet." (`503` from the API).

On Windows with Docker Desktop, the local LiveKit is started with `--node-ip 127.0.0.1` so the
browser can reach its media ports (7881/tcp, 7882/udp).

## Consequences

- The page `Permissions-Policy` from ADR 0015 still turns off the camera, microphone and screen
  capture. Sprint 14 must allow them for this site before video and audio can work (done: ADR
  0017).
- CI starts the LiveKit container. The end-to-end test and an API smoke test use the real LiveKit
  server; the other API integration tests use the fake.
- Recording is not enabled. `LiveSession.recordingEnabled` is stored, but nothing records until
  Sprint 19, after participant notice, school consent and a retention policy are in place.
