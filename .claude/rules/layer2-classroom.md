# Layer 2 — Dhiyora Classroom: Phase Requirements

Layer 2 is built **on top of the existing LMS** — not as an independent application with separate users
and classes. Do not start Layer 2 until the Layer 1 release gate has passed.

## Phase 2.1 — Classroom architecture
Create the classroom data model first (LiveSession, LiveSessionParticipant, LiveSessionEvent,
ClassroomMessage, WhiteboardDocument, WhiteboardSnapshot, Recording, RecordingAccess).
Each live session must be linked to an existing Dhiyora class. See `architecture.md`.

## Phase 2.2 — LiveKit integration
- Use LiveKit; do not write a WebRTC media server ourselves.
- Flow: Teacher Browser → Dhiyora Frontend → Dhiyora Backend → Verify User + Class Enrollment →
  Generate LiveKit Access Token → LiveKit Room (Teacher, Students 1…N).
- Backend generates room-specific, short-lived participant tokens with appropriate permissions.
- Never expose LiveKit API secrets in the browser.

## Phase 2.3 — Schedule and manage live classes
- **Teacher:** schedule a live class; select an existing Dhiyora class; set date and time; add a
  description; invite enrolled students; start the session; end the session.
- **Student:** see upcoming live classes; join an available session; view teacher and participants; leave.

## Phase 2.4 — Audio and video
Camera on/off · Microphone on/off · Speaker selection · Camera selection · Participant list ·
Connection status · Reconnection · Network quality indicators · Permission-denied and device-not-found
error states.

## Phase 2.5 — Screen sharing
- Teacher shares entire screen, application window or browser tab.
- Students view the shared screen during the session.
- Screen-sharing permissions controlled by classroom roles and session settings.

## Phase 2.6 — Classroom chat
- Teacher-to-class messages, student messages, timestamps, participant names, moderation, mute or
  restrict chat, basic message history.
- First version: WebSocket events backed by persistent messages in PostgreSQL.
- Do not rely on WebSocket memory alone for chat history.

## Phase 2.7 — Classroom controls
- **Teacher:** mute participant; remove participant; allow/disable student screen sharing; control chat;
  end classroom; manage participant access.
- **Student:** raise hand; mute/unmute self; enable/disable camera; send messages; leave classroom.
- The server must enforce these permissions. Hiding a button in the frontend is not sufficient.

## Phase 2.8 — Digital whiteboard
- Tools: pen, eraser, text, shapes, lines, arrows, colours, images, undo, redo, clear, save, export.
- Architecture: Teacher Whiteboard → Canvas Rendering → Whiteboard Events → Yjs Document →
  Realtime Synchronization → Student Whiteboards.
- Konva.js for rendering; Yjs for collaborative state synchronization (no custom conflict-resolution engine).
- Implement: local drawing; drawing persistence; realtime synchronization; undo/redo; participant
  permissions; document snapshots; reconnection and synchronization recovery.

## Phase 2.9 — PDF and image annotation
- Teacher: upload a PDF, open it on the whiteboard, navigate pages, annotate, highlight, draw, share
  with students.
- Use PDF.js integrated with the whiteboard layer.

## Phase 2.10 — Recording
- Flow: LiveKit Room → Recording Request → LiveKit Egress → MP4/HLS → Object Storage → Recording
  Metadata → Dhiyora Backend → Student Playback.
- Implement: start recording, stop recording, recording status, processing status, failed-recording
  recovery, playback, access permissions, retention policy.
- Recording is **not** an ordinary file upload; the backend coordinates the recording lifecycle with
  LiveKit and storage.
- Participant notice, school consent, privacy controls and retention policies are required before
  enabling this feature.

## Phase 2.11 — Recording library
- **Teacher:** view recordings, associate recordings with classes, publish recordings, restrict access.
- **Student:** view authorized recordings, watch recordings, resume playback, access relevant class materials.

## Phase 2.12 — Classroom integration (key Layer 1 + Layer 2 workflow)
Teacher Dashboard → My Classes → [Class] → Schedule Live Class → Select Date/Time → Start Classroom →
Students Join (Video, Audio, Screen Share, Chat, Whiteboard) → End Classroom → Save Recording →
Publish Recording → Students Access Recording.
