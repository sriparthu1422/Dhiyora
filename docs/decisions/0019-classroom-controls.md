# 0019 — Classroom controls

- **Status:** Accepted (Sprint 16 plan, items S16-1 to S16-8 and decisions D1 to D7 approved by the
  owner on 2026-12-06)
- **Date:** 2026-12-06
- **Source:** Phase 2.7 (`.claude/rules/layer2-classroom.md`), acceptance tests LIVE-08 and LIVE-09
  (`.claude/rules/testing.md`), ADRs 0016 to 0018.

## The rule this follows

"The server must enforce these permissions. Hiding a button in the frontend is not sufficient."
Every control goes to the API, which checks it with the session's own access check
(`LiveSessionsService.view`), saves it, and has LiveKit enforce it:

| Control                     | Enforced by                                                                     |
| --------------------------- | ------------------------------------------------------------------------------- |
| Mute (microphone or camera) | LiveKit mutes the published track on the server (`mutePublishedTrack`)          |
| Microphone / camera allowed | LiveKit room permissions (`updateParticipant`) and every new room pass          |
| Student screen sharing      | The same: LiveKit stops a screen whose permission is taken away                 |
| Chat for one student        | The API refuses the message (`403`)                                             |
| Remove                      | LiveKit disconnects them; the API refuses a new pass; presence refuses old ones |

Students' room passes still can't send data, so raising a hand goes through the API too. Only the
class's teacher controls; administrators can look (read only); students raise and lower their own
hand. Teacher actions work only while the class is live and only on actively enrolled students of
the class.

## S16-1, D4: raise hand (LIVE-08)

- Saved on the student's `LiveSessionParticipant` (`handRaisedAt`), so it survives a reload.
- The teacher sees raised hands first raised first, with the time, and can lower any; the student
  lowers their own. Only the teacher sees the list.
- A hand goes down when the student leaves the room (LiveKit's webhook), but not when an older tab
  of theirs closes.

## S16-2, D1: mute (LIVE-09)

- "Mute" (microphone or camera) and "Mute everyone" (every student's microphone) are done by LiveKit
  on the server; the student is told "The teacher turned off your microphone."
- D1: the student may turn it on again, as in most video calls. To keep it off, the teacher switches
  "Can use microphone" off (S16-3).

## S16-3, S16-5, D2, D5: what each student may use

- Per student: microphone, camera, screen sharing and chat (`LiveSessionParticipant`:
  `microphoneAllowed`, `cameraAllowed`, `screenShareAllowed`, `chatAllowed`).
- Switching a device off mutes it first (so it goes quiet at once), then changes the student's
  LiveKit permissions. A reload or reconnect gets a pass built from the saved settings, and when
  LiveKit reports the student joined, the API applies them again (a pass issued just before a
  change can't get round it).
- LiveKit reads an empty list of allowed sources as "everything", so a student allowed nothing gets
  `canPublish: false` instead.
- D2: one student at a time may share a screen; allowing another takes it from the first. The
  student's page shows Share screen only when allowed; the browser test shows that taking the
  permission away stops the screen on LiveKit's side, whatever the page does.
- D5: chat can be turned off for one student ("The teacher has turned off chat for you.").
- LiveKit is called before anything is saved: if it can't be reached, the teacher gets `503` and
  nothing changes.

## S16-4, D3: remove and let back in

- The teacher removes a student from this session: saved first (`blockedAt`, `blockedById`), then
  LiveKit disconnects them. If LiveKit can't be reached, the student still can't join again, and
  trying the removal again disconnects them.
- A removed student gets `403` for a new pass ("The teacher removed you from this class. You can
  join again if the teacher lets you back in."), can't write in the chat and can't raise a hand.
  A pass issued before the removal is refused when LiveKit reports the join.
- Their enrollment in the class doesn't change. "Let back in" clears the block.

## D6: records

- Every action is a session event (`LiveSessionEvent`: `HAND_RAISED`, `HAND_LOWERED`,
  `PARTICIPANT_MUTED`, `PERMISSIONS_CHANGED`, `PARTICIPANT_REMOVED` with the reason,
  `PARTICIPANT_READMITTED`).
- Permission changes, removals and letting back in are also audited (`live.participant.access`,
  `live.participant.remove`, `live.participant.readmit`). Hands and simple mutes are not, so they
  don't fill the audit log.

## Messages in the room

The API sends changes on the topic `dhiyora.controls`, only to the people concerned
(`destinationIdentities`): the teacher gets `{ type: 'student' }`, a student gets their own
`{ type: 'access' }` and `{ type: 'muted' }`. As with chat, browsers accept these only from the
server (no participant) and only in these exact shapes, and read the saved state again after a
reconnect.

## Not in this sprint

Whiteboard permissions (Sprint 17). Waiting rooms and co-teachers are not in the plan documents.
Live attendance from time in the class is Sprint 20.

## Tests

- **API integration** (`apps/api/test/live/live-controls.e2e-spec.ts`, 16 tests): hands (and who may
  raise them, the rate limit, lowered on leave), mutes, "mute everyone", permissions in room passes,
  one screen sharer, chat per student, permissions applied again on join, LiveKit unreachable,
  removal and letting back in (old passes refused, enrollment unchanged), other schools and
  outsiders, administrators read only, INT-10.
- **Unit:** room permissions with restrictions (`live-rules.spec.ts`); the request schemas;
  `apps/web/lib/live-controls.spec.ts` and the chat helpers.
- **Playwright** (`apps/web/e2e/classroom-controls.spec.ts`), with the real LiveKit server:
  - LIVE-08 and LIVE-09; a locked microphone LiveKit refuses, also after a reload; chat off for one
    student;
  - a student shares a screen when allowed, and it stops when the permission is taken away; removal
    and letting back in.
