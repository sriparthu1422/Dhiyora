# 0008 — School and class management

- **Status:** Accepted (Sprint 6 plan and recommendations S6-1 to S6-5 approved by the owner on 2026-12-04)
- **Date:** 2026-12-04
- **Source:** Plan Phase 1.6 (school and class management), acceptance tests SCH-01 and CLS-01 to CLS-05.

## Decision

### Who does what

- **S6-1 — Schools:** only the platform administrator creates schools (`POST /api/schools`). School
  administrators manage their own school's teachers (invitations and teacher access requests, ADR 0006).
- **Classes:** a teacher creates classes in a school where they hold `class.create`, and manages only
  classes they own. School administrators (`class.manage`) **see** every class in their school but do not
  change them in this sprint.
- **Students** see a class only while they hold the STUDENT role in its school **and** an `ACTIVE`
  enrollment. They never see the class code.
- Anyone else, including every user of another school, gets `404 Class not found`: the API does not reveal
  that a class exists (CLS-05). Changes to an archived class return `409`.

### Class codes

- 8 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no `0/O`, `1/I`), generated on the server with
  `crypto.randomInt` and shown as `ABCD-EFGH`. A unique index guarantees uniqueness; a clash retries up to
  5 times.
- Students may type the code in any case, with spaces or hyphens.
- Teachers can rotate the code (the old code stops working at once) and set or clear an expiry date.
- An unknown, rotated, expired or archived-class code, or a code of an inactive school, all return the same
  `404` message, so codes cannot be probed. Joining is limited to **10 attempts per minute** per client.
- Codes are never written to the audit log.

### Joining

- **S6-2:** a code entered by someone who is not yet a student of the school only creates a `PENDING`
  request. The STUDENT role (and student profile) is granted when the teacher approves.
- **S6-3:** "Approve students before they join" is **on** by default. When a teacher turns it off, only
  students already in the school join at once; S6-2 still applies to everyone else.
- **S6-4:** unanswered requests expire after **14 days** (`EXPIRED`); approving an expired request returns
  `410`.
- **S6-5:** a removed or rejected student may ask again, but always needs approval.
- One enrollment row per student and class (existing unique index); a repeat request reuses it.
- Teachers can also invite a student by email to a class. Accepting the invitation enrolls the student
  directly (and grants the STUDENT role). A partial unique index allows one pending invitation per class
  and email.
- Removing a student sets the enrollment to `REMOVED`; it does not remove their STUDENT role in the school.

### Audit

`school.create`, `class.create`, `class.update`, `class.archive`, `class.restore`, `class.code.rotate`,
`subject.create`, `subject.rename`, `subject.delete`, `enrollment.request`, `enrollment.join`,
`enrollment.approve`, `enrollment.reject`, `enrollment.remove`, plus the existing role-grant entries.

### Web

- Teacher: My classes, class page (Overview, Students, Requests, Subjects tabs), Students.
- Student: My classes (join by code, class invitations, my requests), class page, My subjects. A student
  with no school can join a class from the onboarding page.
- Admin: Schools, Teachers, Classes, with a school picker when the user administers more than one school.
- TanStack Query does not retry `4xx` responses (except `408` and `429`), so "not found" and "forbidden"
  are shown at once instead of after several retries.

## Consequences

- Database change: one migration (`20261204100000_class_management_indexes`) adding an index on
  `Enrollment(classId, status)` and the partial unique index on pending class invitations. No new tables.
- No new dependencies. The `Switch` component was added to `@dhiyora/ui` (shadcn/Radix, already approved).
- Deferred: school administrators editing classes, enrollment end dates for active students, email
  delivery of invitations, removing a student's school role when they leave every class.
- The join rate limit is per client IP; many students behind one school network share it.
