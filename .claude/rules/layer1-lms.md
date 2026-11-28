# Layer 1 — Dhiyora LMS: Phase Requirements

Layer 1 is implemented completely, and its release gate passed, before Layer 2 starts.

## Phase 1.1 — Project foundation
Tasks: create GitHub repository `dhiyora`; Node.js LTS; VS Code; Git; Docker Desktop; configure pnpm;
configure Turborepo; create Next.js app; create NestJS app; configure TypeScript; ESLint and Prettier;
environment variables; Git branches; project documentation. Structure: see `architecture.md`.

Completion criteria:
- Frontend starts successfully.
- Backend starts successfully.
- Both applications communicate.
- PostgreSQL is accessible.
- GitHub repository is working.
- TypeScript and lint checks pass.

## Phase 1.2 — Database architecture
Establish the database before building dashboards. Entities and relationships: see `architecture.md`.
Support multiple schools from the beginning with tenant ownership on school-owned records.

## Phase 1.3 — Google authentication
See `security.md`.

## Phase 1.4 — UI design system
Build before dashboards. All three interfaces use the same design system.
- Components: Button, Input, Select, Dropdown, Dialog, Modal, Sidebar, Navbar, Tabs, Table, Pagination,
  Card, Badge, Avatar, Tooltip, Toast, Skeleton, Loading, Empty State, Error State.
- Also: Dhiyora logo placement, typography system, colour palette, light and dark themes, responsive
  layouts, navigation system, dashboard components.

## Phase 1.5 — Role-based dashboards
Separate experiences sharing the same authentication, database and backend.
- **Teacher:** overview and statistics, my classes, students, assignments, quizzes, attendance, study
  materials, results, live class schedule (future Layer 2 connection).
- **Student:** my classes, my subjects, study materials, assignments, quizzes, results, attendance,
  upcoming live classes, class recordings.
- **Admin:** user, teacher, student, school and class management; reports; system settings; audit logs.

## Phase 1.6 — School and class management
- **Teacher:** create class; edit class details; assign a subject; generate a unique class code; invite
  students; approve enrollment requests; remove students; view class information.
- **Student:** find or enter a class code; request enrollment; wait for approval if required; join the
  class; view enrolled subjects; access class materials.
- Support enrollment expiry, code rotation and duplicate-enrollment prevention.

## Phase 1.7 — Study materials
- Teachers upload PDFs, images, documents, presentations and videos.
- Students view materials, download permitted files and access class resources.
- Flow: Teacher → Upload File → NestJS API → File Validation → Google Cloud Storage → PostgreSQL
  Metadata → Authorized Student.
- Use signed URLs and authorization checks; never expose private bucket objects publicly.

## Phase 1.8 — Assignment management
- **Teacher:** create assignment, add instructions, attach files, set due date, publish, view
  submissions, grade submissions, give feedback.
- **Student:** view assignments, upload answers, submit, view submission status, view grades and feedback.
- Statuses: `DRAFT`, `PUBLISHED`, `SUBMITTED`, `LATE`, `UNDER_REVIEW`, `GRADED`, `RETURNED`.

## Phase 1.9 — Quiz and assessment
- Question types: multiple choice, true/false, short answer.
- **Teacher:** create quiz, add questions, set marks, set time limit, schedule, publish, review attempts.
- **Student:** start quiz, answer questions, save answers, submit, view results.
- Server-side timing, attempt limits, grading rules and submission integrity — never trust
  browser-side calculations.

## Phase 1.10 — Attendance
- **Teacher:** mark attendance; edit attendance where authorized; view records; export reports.
- **Student:** view personal attendance and attendance history.
- Later, Layer 2 can record live-class attendance from verified participation events; it must
  distinguish joining a room from actually attending a meaningful portion of a session.

## Phase 1.11 — Notifications
- Start with in-app notifications: new assignment published, assignment due soon, new quiz published,
  assignment graded, class schedule changed, live class starting, recording available.
- Use Redis and BullMQ for background processing when appropriate.
- Email and push notifications may be added through providers later (not now).

## Phase 1.12 — LMS completion
The full Layer 1 workflow must pass its tests before Layer 2 begins. See `release-gates.md`.
