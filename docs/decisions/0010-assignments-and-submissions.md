# 0010 — Assignments and submissions

- **Status:** Accepted (Sprint 8 plan and decisions S8-1 to S8-7 approved by the owner on 2026-12-05)
- **Date:** 2026-12-05
- **Source:** Plan Phase 1.8 (assignment management), acceptance tests ASM-01 to ASM-04.

## Decision

### Lifecycle

- An assignment belongs to one class (and its school). It is created as a **draft** by the class's
  teacher (`assignment.manage`), who adds instructions, an optional due date, maximum marks (1–1000,
  up to 2 decimals), an optional subject of the class and up to 5 files, then **publishes** it.
  Students never see drafts.
- A due date must be in the future when it is set or changed. A draft whose due date has passed must
  get a new date before it can be published.
- **S8-5:** a published assignment can go back to draft only while nobody has handed in. Only drafts
  can be deleted; deleting removes their files from storage. Published assignments with work are kept.
- Maximum marks cannot change once any work has marks.

### Hand-in (ASM-02, ASM-03)

- An enrolled student (`assignment.submit`, active enrollment, published assignment) hands in a
  written answer and/or up to 5 files in one multipart request. At least one of the two is required.
- **S8-2:** the API decides "late" from its own clock: work handed in after `dueAt` gets status `LATE`
  and `Submission.late = true` (the flag stays when the status moves on). Each assignment has
  "Accept late work" (on by default); when off, hand-ins after the due date are refused (`409`).
- **S8-3:** a student may hand in again (replacing the answer, keeping chosen files, adding new ones)
  until the teacher starts reviewing. A later hand-in after the due date is late. The update is
  conditional on the status in the same transaction, so a teacher starting a review at the same moment
  wins.
- **S8-4:** files are the study-material document and image types (PDF, PNG, JPEG, WEBP, GIF, DOCX,
  PPTX, XLSX), 25 MB each, no video, with the same content-signature check as Sprint 7. The check now
  lives in `apps/api/src/storage/uploads.ts` and is shared by materials and assignments.
- Storage names: `schools/<school>/classes/<class>/assignments/<assignment>/<uuid>` for teacher files
  and `…/submissions/<student>/<uuid>` for hand-ins. Hand-in files are `PRIVATE` and reachable only by
  the student, the class's teacher and school administrators, through 5-minute signed links.

### Review and grading (ASM-04)

- Only the class's own teacher (`submission.grade`) grades. Statuses:
  `SUBMITTED`/`LATE` → `UNDER_REVIEW` (feedback without marks) → `GRADED` (marks saved) →
  `RETURNED`.
- **S8-1:** saved marks and feedback stay hidden from the student until the teacher returns the work.
  "Save and return" does both in one step. Returned work can be updated only by returning it again.
- Marks must be between 0 and the assignment's maximum. The grade request is applied only if the
  submission has not changed since it was read (otherwise `409`, reload).
- **S8-6:** returning writes a `Result` row (`source = ASSIGNMENT`, marks, maximum, `publishedAt`);
  returning again updates it. The Results pages come after Sprint 9 so they can show quizzes too.

### Access

- Class rules of ADR 0008: the class's teacher manages and grades; school administrators view
  assignments, submissions and files, read-only; students see published assignments of classes they
  are actively enrolled in and only their own work. Anyone else, including other schools, gets `404`.
- A student removed from the class loses access at once; their work stays and is listed for the
  teacher as "Left the class". Archived classes are read-only (no new assignments, no hand-ins).
- The browser never sets statuses, times, late flags or results: unknown fields are discarded by
  validation and every value is computed on the server.
- Audit: `assignment.create`, `assignment.update`, `assignment.publish`, `assignment.unpublish`,
  `assignment.delete`, `assignment.attachment.add`, `assignment.attachment.remove`,
  `submission.submit`, `submission.resubmit`, `submission.grade`, `submission.return`.

### Events and notifications (S8-7)

No event bus and no notifications in this sprint. The audit entries record each step; the domain
events (`AssignmentPublished`, `AssignmentSubmitted`, `AssignmentGraded`) and the in-app
notifications for them are planned with Redis/BullMQ in Sprint 10.

## Consequences

- Database: one migration (`20261205110000_assignments`) adding `Assignment.acceptLateSubmissions`,
  `Submission.late` and two indexes. No new tables.
- Changing a due date does not change the late flag of work already handed in.
- Students who never hand in have no submission, so the teacher cannot give them marks in Sprint 8.
- No per-student deadline extensions, rubrics, group work, comments threads or plagiarism checks.
- The teacher sees work in the browser via signed links; Word, PowerPoint and Excel hand-ins must be
  downloaded to read (no in-browser preview).
