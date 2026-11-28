# Release Gates

## Layer 1 release gate (Phase 1.12)

Do not start Layer 2 until this entire workflow has passed its tests:

Google Login → Teacher Dashboard → Create School/Class → Generate Class Code → Student Google Login →
Join Class → Teacher Publishes Materials → Student Views Materials → Teacher Publishes Assignment →
Student Submits → Teacher Grades → Student Views Result → Teacher Publishes Quiz → Student Takes Quiz →
Student Views Score.

## Layer 1 + Layer 2 release gate (before Layer 3)

1. **Layer 1 completion** — all LMS functional and security test cases pass.
2. **Layer 2 completion** — live classes, whiteboard, collaboration and recording work.
3. **Integration verification** — LMS and Classroom workflows work end-to-end.
4. **Performance verification** — defined concurrency and reliability targets are achieved.
5. **Security verification** — no unresolved critical or high-severity release-blocking vulnerabilities.
6. **Regression testing** — existing functionality continues to work after integration.
7. **User acceptance testing** — teacher and student workflows are manually verified.
8. **Release approval** — test reports, deployment and backup/recovery procedures are approved.

Only then is Layer 3 authorized.

## Acceptance rule

- Zero unresolved critical/high-severity security findings.
- Zero failing mandatory tests.
- All required business workflows passing.
- Non-blocking lower-severity issues must be documented and accepted explicitly.

Passing a checklist is not enough: actual automated test results, logs, reports and reproducible
evidence are required.

## Target end-to-end journeys (Layer 1 + Layer 2 complete)

**Teacher:** Google Sign-In → Teacher Dashboard → Create School/Class → Add Students → Upload Study
Materials → Create Assignment → Schedule Live Class → Conduct Live Class → Use Digital Whiteboard →
Record Session → Publish Recording → Grade Assignments → Review Student Performance.

**Student:** Google Sign-In → Student Dashboard → Join Class → Access Study Materials → View
Assignments → Submit Work → Join Live Class → Interact With Teacher → Use Classroom Whiteboard →
Watch Recordings → Take Quizzes → View Results.
