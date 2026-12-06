# 0017 — Video and audio in live classes

- **Status:** Accepted (Sprint 14 plan, items S14-1 to S14-7 and decisions D1 to D6 approved by the
  owner on 2026-12-06)
- **Date:** 2026-12-06
- **Source:** Phase 2.4 (`.claude/rules/layer2-classroom.md`), acceptance tests LIVE-05 and LIVE-06
  (`.claude/rules/testing.md`), and ADR 0016 (live classes with LiveKit).

Sprint 14 adds video and audio to the live classroom built in Sprint 13. Everyone in a class can turn
their own camera and microphone on and off, choose their devices, see who is connected and how good
each connection is, and reconnect after a drop. The browser explains blocked or missing devices.

No database, API or dependency changes: the room passes from Sprint 13 already allow the right
devices, and `livekit-client` is already installed.

## S14-1, D1: the page security policy

The `Permissions-Policy` header (ADR 0015) changes from turning everything off to:

```
camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=(), usb=()
```

- The camera, microphone and screen capture are allowed for **this site's own pages**, on the whole
  site. Embedded frames from other sites never get them. Location, payment and USB stay off.
- The browser still asks each person before turning a device on.
- The whole site rather than only the room pages, because a browser keeps the policy of the page it
  first loaded. Opening a class from the dashboard would otherwise have to reload the whole page.

## S14-2, S14-3, D2, D3: the classroom

- A grid with one tile per person: their video, or their initials when the camera is off. The
  teacher comes first and is marked; the person speaking is outlined. Your own picture is mirrored.
  One column on phones, two on tablets, three on wide screens.
- **D2:** everyone joins with the camera and microphone **off** and turns them on with the
  Microphone and Camera buttons. The pressed state of each button says whether it is on.
- Each tile and the people list show whose microphone is off.
- **D3:** everyone in the class sees and hears everyone. Teachers hiding students' video from each
  other, and muting or removing students (enforced by the server, LIVE-09), are Sprint 16.
- Your own microphone is never played back to you.

## S14-4, D5: choosing devices

- A camera, microphone and speaker list. Names are hidden by browsers until a device is allowed, so
  a list appears once that device has been turned on.
- Speaker choice needs `setSinkId`; where a browser lacks it (Safari), the page says the system
  speaker is used.
- A device plugged in or removed during class updates the lists.
- **D5:** the choice is remembered in this browser (`localStorage`, key `dhiyora.live.devices`,
  device IDs only). Nothing is sent to the server. A remembered device that is gone is ignored.

## S14-5: connection and reconnection

- The status shows Connected, Reconnecting… or Not connected. While reconnecting, a message asks the
  person to stay on the page.
- Each tile shows the connection quality LiveKit reports: Good, Fair, Poor or Lost.
- LiveKit reconnects by itself and brings back the published camera and microphone. If it cannot,
  the existing Try again button joins again and turns back on what the person had on.

## S14-6: problems explained

| Problem                                | Message                                                     |
| -------------------------------------- | ----------------------------------------------------------- |
| The browser blocked the device         | "Your browser blocked the camera" and how to allow it       |
| No device                              | "No microphone found": connect one, or check it is on       |
| The device is in use by another app    | "Your camera is being used by another app": close that app  |
| Anything else                          | "Couldn't turn on your camera": try again or choose another |
| The browser waits before playing sound | "Start audio" button (Safari on iPhone and iPad)            |

The browser's error names are grouped the same way as LiveKit's `MediaDeviceFailure`
(`apps/web/lib/live-media.ts`). LiveKit sometimes reports a failure without throwing, so the page also
checks that the device really started, and listens for device errors later in the class.

## D4: video quality

| Who      | Captured up to | Also sent (simulcast) |
| -------- | -------------- | --------------------- |
| Teacher  | 720p           | 360p, 180p            |
| Students | 360p           | 180p                  |

Adaptive streaming and dynacast stay on, so each viewer receives the size it shows and unused layers
are not sent. This keeps a 25-person class within school bandwidth; the load tests at 25, 50 and 100
people are in Sprint 21.

## Security

- Camera, microphone and screen capture are allowed only for Dhiyora's own pages, and the browser
  asks first.
- Students still cannot share their screen or send data: the room pass (ADR 0016) enforces this on
  the LiveKit server, and is unchanged.
- No video or audio passes through Dhiyora's servers or is stored. Recording is Sprint 19.

## Tests

- **Unit** (`apps/web/lib/live-media.spec.ts`): error grouping and messages, signal labels, tile
  order, initials, remembered devices (including bad stored values), video quality by role.
- **Playwright** (`apps/web/e2e/video-audio.spec.ts`), with the real LiveKit server and Chrome's
  simulated camera and microphone:
  - LIVE-05: the teacher's camera reaches the student and plays, then switches off;
  - LIVE-06: the teacher's microphone reaches the student, then switches off; your own is not
    played back;
  - a student's camera reaches the teacher;
  - choosing another microphone, remembered after reloading the page;
  - a blocked camera and a missing microphone are explained, and the person stays in the class;
  - the browser goes offline: "Reconnecting…", then Connected again with the camera still on.
- `hardening.spec.ts` checks the new `Permissions-Policy`.
- The Playwright tests now run in the full Chromium build (`channel: 'chromium'`) with
  `--use-fake-device-for-media-stream`: Playwright's smaller headless shell cannot capture media.
