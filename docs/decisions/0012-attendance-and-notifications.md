# 0012 — Attendance and notifications

- **Status:** Accepted (Sprint 10 plan, decisions S10-1 to S10-8 and the `bullmq` dependency approved
  by the owner on 2026-12-05)
- **Date:** 2026-12-05
- **Source:** Plan Phase 1.10 (attendance) and Phase 1.11 (notifications); acceptance tests ATT-01,
  ATT-02, NOT-01 and NOT-02.

## Decision

### Attendance (ATT-01, ATT-02)

- **S10-1:** the class's own teacher (`attendance.mark`) marks or changes any day up to today, never a
  future day. Archived classes are read-only (`409`). School administrators can view but not change.
  Every save that changes something writes one audit entry (`attendance.mark` for the first save of a
  day, `attendance.update` afterwards) with the old and new status and note of each changed student.
- **S10-2:** the marking sheet shows the class for one day. Everyone starts as present; the teacher
  marks the exceptions (absent, late, excused), may add a note (up to 200 characters) and saves the
  whole class at once. Only current students can be marked; students who have left keep their
  records and are shown as "Left the class".
- **S10-3:** `School.timezone` (IANA name, default `Asia/Kolkata`) decides what "today" is. Dates are
  stored as calendar days (`@db.Date`), not times, so they never move between days.
- **S10-4:** rate = (present + late) ÷ (present + late + absent). Excused days are left out; with
  nothing counted the rate is shown as "—".
- **S10-5:** the teacher downloads a CSV (Date, Student, Email, Status, Note) for up to 366 days.
  Cells that a spreadsheet would run as a formula get a leading apostrophe. Exports are audited
  (`attendance.export`).
- Students (`attendance.view.own`) see only their own records and rate, per active class.

### Notifications (NOT-01, NOT-02)

- **S10-6:** in-app notifications are sent now for: assignment published, assignment due within 24
  hours (only to students who have not handed in), quiz published, and work returned with a grade.
  Saving a grade without returning it sends nothing (S8-1). "Class schedule changed" waits until
  classes have a schedule; "live class starting" and "recording available" come with Layer 2.
- **S10-7:** domain events (`AssignmentPublished`, `AssignmentReturned`, `QuizPublished`,
  `QuizCompleted`) are published in-process after the change is committed. Listeners queue a
  background job on Redis with **BullMQ**; the job looks up the current recipients (active
  enrollments, active accounts, class not archived) and inserts the notifications. Jobs retry 5 times
  with growing delays. `Notification.dedupeKey` with a unique `(userId, dedupeKey)` index means a
  retried job, or publishing again after going back to draft, never sends a second copy. A new due
  date or a new return is a new subject.
- **S10-7:** a scheduled job runs every 15 minutes: it sends the due-soon reminders and submits quiz
  attempts whose time ran out (S9-2 previously waited for someone to read them).
- If Redis is down, the request that published or returned something still succeeds; queuing fails
  fast (2 seconds), is logged, and the health check reports `redis: down` (`503`).
- **S10-8:** a bell in the top bar shows the unread count (polled every 60 seconds and when the tab
  gets focus) and the latest 10, with "Mark all as read". A Notifications page lists everything,
  newest first, with read status. Opening a notification marks it read. Instant (WebSocket) updates
  come with Layer 2.
- Users only ever read or change their own notifications (`404` otherwise). The text and link are
  built on the server from the stored payload.

## Consequences

- One migration (`20261206090000_attendance_notifications`): `School.timezone`,
  `Notification.dedupeKey` with its unique index, and indexes `Attendance(classId, date)` and
  `Notification(userId, createdAt)`.
- New dependency `bullmq` (5.x, which includes its own Redis client). BullMQ 6 needs `ioredis`
  installed separately, so 5.x keeps the approved dependency list unchanged. Queue keys are prefixed
  with `NODE_ENV`, so the development server and automated tests never take each other's jobs.
- `REDIS_URL` is validated at startup (default `redis://localhost:6379`); CI runs a Redis service.
- Not included: email and push notifications, notification preferences, live-class attendance
  (Layer 2), school-wide attendance reports (Sprint 11), editing a school's time zone in the UI
  (Sprint 11 settings).
