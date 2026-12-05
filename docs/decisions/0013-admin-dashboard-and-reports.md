# 0013 — Admin dashboard and reports

- **Status:** Accepted (Sprint 11 plan, decisions S11-1 to S11-8 approved by the owner on 2026-12-05)
- **Date:** 2026-12-05
- **Source:** Plan Phase 1.5 (Admin dashboard: user, teacher, student, school and class management;
  reports; system settings; audit logs); acceptance test AUD-01. Also completes items deferred to
  Sprint 11: the suspend action (ADR 0006), results export (S9-6), school-wide attendance reports
  and editing a school's time zone (ADR 0012).

## Decision

- **S11-1 (who sees what):** a school administrator sees and manages only the schools they
  administer (the school picker chooses one); the platform administrator sees every school and can
  also list every account. Routes under `/schools/:schoolId/…` refuse other schools (`403`, as
  before); a person or audit entry outside the administrator's schools is "not found" (`404`).
- **S11-2 (suspension):** suspension blocks the whole account. A school administrator may suspend
  someone only if every role they hold is in schools that administrator administers; otherwise
  "Remove from school" is the tool. The platform administrator may suspend anyone except a platform
  administrator. Nobody suspends themselves. A reason (3–500 characters) is required. All the
  person's sessions end in the same transaction; reactivating restores access; nothing is deleted.
  One audit entry (`user.suspend` / `user.reactivate`) is written per school the person belongs to,
  so each school's administrators see it.
- **S11-3 (removing a role in a school):** a teacher only when none of their classes in the school is
  active (archive first); a student's active enrollments end (`REMOVED`) and waiting join requests
  are declined, while grades, work and attendance stay; the school's last administrator cannot be
  removed; nobody removes their own role. Removals in one school are serialised (row lock on the
  school) so two administrators cannot remove each other at once. Audited as `role.revoke`; the
  person can be invited again.
- **S11-4 (reports):** for one school and a period of up to 366 days. Attendance: rate per class,
  the 10 lowest student rates (per class) and a CSV. Results: per class, graded items, the class
  average (mean of student averages) and each student's average (marks ÷ marks available); only
  results that became visible in the period count (returned work, S8-1; finished quiz attempts, best
  attempt per quiz, S9-3), with the period in the school's time zone. Results CSV for administrators
  (school) and for the class's teacher and school administrators (one class, one column per item).
  All CSVs are formula-safe and audited (`attendance.report.export`, `results.report.export`,
  `results.export`).
- **S11-5 (settings):** name, time zone (any IANA name the server knows, stored as written) and the
  default for "approve students before they join" on new classes (new column
  `School.defaultJoinRequiresApproval`, default on; teachers still choose per class, and the create
  dialog starts from the school's default). Code and status are read-only. Changes are audited
  (`school.settings.update`) with old and new values of the changed fields only; saving without a
  change records nothing.
- **S11-6 (audit log):** read-only, newest first, cursor paging; filters: school, action (prefix),
  person (name or email), dates (in the school's time zone, or UTC across schools). No endpoint
  changes or deletes entries.
- **S11-7 (overview):** teachers, students, active classes, waiting join and access requests,
  attendance over the last 30 days, and the 5 latest audit entries (with `audit.view`).
- **S11-8 (not included):** bulk import, deleting schools, inactive-school enforcement, notification
  and email settings, changing an administrator's role, charts.

## Consequences

- One migration (`20261207090000_admin_reports`): `School.defaultJoinRequiresApproval` and the index
  `AuditLog(createdAt)`.
- No new dependencies. Existing permissions (`user.manage`, `user.suspend`, `student.manage`,
  `report.view`, `settings.manage`, `audit.view`) are now enforced on real routes.
- The default per-address rate limit is read from `RATE_LIMIT_PER_MINUTE` (default 300, unchanged).
  Only the browser test run raises it, because every test browser shares 127.0.0.1; stricter route
  limits (sign-in, joining by code, uploads, exports) are unchanged.
- The admin dashboard has no placeholder sections left, so the admin `[section]` route was removed.
- **Security finding (pre-existing):** the web server forwards a client's own `X-Forwarded-For` to
  the API, which trusted it from loopback, so a client could choose the address used for rate limits
  and recorded with sessions and audit entries. Fixed in [ADR 0014](0014-trusted-client-address.md).
