# 0011 — Quizzes, assessments and Results pages

- **Status:** Accepted (Sprint 9 plan, decisions S9-1 to S9-7 and the quiz limits approved by the
  owner on 2026-12-05)
- **Date:** 2026-12-05
- **Source:** Plan Phase 1.9 (quiz and assessment), acceptance tests QUIZ-01 to QUIZ-04; the Results
  sections of the Teacher and Student dashboards (Phase 1.5).

## Decision

### Building a quiz (QUIZ-01)

- A quiz belongs to one class (and its school). The class's teacher (`quiz.manage`) creates a
  **draft**, adds questions, sets an optional opening time, a closing time, an optional time limit
  (1–300 minutes) and the attempts allowed (1–5), then **publishes** it. Students never see drafts.
- Question types: multiple choice (2–6 choices, one correct), true/false, short answer (1–5
  accepted answers). Marks per question 0.5–100 (up to 2 decimals); at most 100 questions.
- **S9-5:** questions can be added, changed, reordered or removed only while the quiz is a draft.
  Publishing needs at least one question and a closing time in the future. A published quiz can go
  back to draft only while nobody has started it; only drafts can be deleted. After publishing, only
  the title, description and a later (future) closing time can change.
- Correct answers are stored in `Question.correctAnswer`. Student responses are built field by
  field, so no correct answer, accepted answer or option flag reaches a student before review.

### Taking a quiz (QUIZ-02, QUIZ-03)

- An actively enrolled student (`quiz.attempt`) starts an attempt while the quiz is open. The server
  records the start and computes the **deadline** (S9-2): the earlier of start + time limit and the
  closing time. Answers are saved as the student goes (`PUT …/answers`, merged, 120 saves/minute)
  and accepted until the deadline plus 10 seconds of network grace.
- **S9-2:** an attempt still open after its deadline is submitted automatically, with the answers
  saved so far and `submittedAt` = the deadline, whenever anyone next reads it (the student, the
  teacher's attempt list or the Results pages). Audit: `quiz.attempt.autosubmit`, no actor.
- The browser's countdown uses the server's time (`serverNow`) and is for display only.
- Marking is done on the server at submission; any score or result sent by the browser is ignored.
  Multiple choice and true/false are right or wrong. **S9-1:** short answers are compared with the
  accepted answers after normalising (Unicode NFC, trimmed, spaces collapsed, lower case); the
  class's teacher (`quiz.review`) may then change short-answer marks (0 to the question's marks). The
  score and the Result are recalculated; the change is checked against the attempt's `gradedAt`
  (`409` if it changed meanwhile).
- Attempt statuses: `IN_PROGRESS` → `GRADED` (submission and marking happen together; `SUBMITTED`
  is not used).

### Attempts and scores (QUIZ-04)

- **S9-3:** 1–5 attempts per student; only one in progress at a time (a partial unique index, so
  two simultaneous starts give one `201` and `409`s). The **best** score counts. Each graded attempt
  writes a `Result` row (`source = QUIZ`).
- **S9-4:** the student sees their score straight after submitting. The per-question review with the
  correct answers appears only once the quiz has closed.

### Results pages (S9-6)

- Read-only. Teacher: one class at a time, every student (plus leavers with results) against every
  published assignment and quiz. Student: per class, returned assignment marks and best quiz scores.
- Assignments count once returned (ADR 0010); quizzes once graded (best attempt).
- Permissions: `result.view.class` (teacher of the class; school administrators read-only) and
  `result.view.own` (the student, active enrollments).

### Access

- Class rules of ADR 0008 apply: anyone outside the class or school gets `404`; archived classes are
  read-only (`409`). Students removed from the class lose access at once; their attempts stay and
  are listed as "Left the class". School administrators can view quizzes and attempts but not
  change them.
- Audit (S9-7): `quiz.create`, `quiz.update`, `quiz.publish`, `quiz.unpublish`, `quiz.delete`,
  `quiz.question.add`, `quiz.question.update`, `quiz.question.remove`, `quiz.attempt.start`,
  `quiz.attempt.submit`, `quiz.attempt.autosubmit`, `quiz.attempt.mark`. No domain events or
  notifications yet; `QuizPublished` and `QuizCompleted` come with notifications in Sprint 10.

## Consequences

- Database: one migration (`20261205120000_quizzes`): `QuizAttempt.questionMarks` (JSON, per-question
  marks and whether the teacher changed them), the partial unique index
  `QuizAttempt_one_in_progress_key`, and indexes `Quiz(classId, status)` and
  `QuizAttempt(quizId, status)`. No new tables.
- Overdue attempts are closed when read, not by a background job; until someone reads them they stay
  `IN_PROGRESS` in the database, but no late answer can be accepted. A BullMQ job may close them in
  Sprint 10.
- No question banks, random order, images in questions, partial credit for multiple choice, or
  per-student extra time.
- Closing a quiz early is done by moving its closing time earlier (it must stay in the future).
