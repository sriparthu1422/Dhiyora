# Project Scope, Stages and Frozen Decisions

## Product layers

### Layer 1 — Dhiyora LMS (build first)
Google authentication · Teacher and student accounts · Admin dashboard · School and class management ·
Subjects and enrollment · Assignments and submissions · Quizzes and assessments · Study materials and
file management · Attendance and results · Notifications and reports.

### Layer 2 — Dhiyora Classroom (build second)
Live classes · Audio and video · Screen sharing · Real-time classroom chat · Participant management ·
Raise hand and mute controls · Digital whiteboard · PDF and image annotation · Recording and playback ·
Classroom collaboration.

Layer 2 is developed **on top of the existing LMS**. It is not an independent application with
separate users and classes. Example: a teacher schedules a live class from an existing course, invites
enrolled students, conducts the class, saves its recording and makes it available to the same students.

### Layer 3 — Dhiyora Intelligence (deferred)
AI Tutor · AI Quiz Generator · AI Homework Generator · AI Lesson Planner · AI Summaries ·
RAG and vector search · AI-powered learning analytics. **Not implemented now.** See `ai-restrictions.md`.

## Development stages

| Stage | Work | Completion requirement |
|-------|------|------------------------|
| 0 | Architecture and requirements | Approved specifications |
| 1 | Layer 1 — LMS | All LMS tests pass |
| 2 | Layer 2 — Classroom | All classroom tests pass |
| 3 | Layer integration | Both layers work together |
| 4 | System-wide testing | All release tests pass |
| 5 | Layer 3 preparation | AI-ready architecture, no AI implementation |

Only after Stage 5 is approved will a separate AI development programme start.

## Sprint execution order

Sprints are development milestones, not fixed calendar durations. Estimate each sprint after
inspecting the actual requirements and codebase.

| Sprint | Work | Layer |
|--------|------|-------|
| 1 | Repository, tooling and architecture | Foundation |
| 2 | Database and Prisma | Foundation |
| 3 | Google authentication | Layer 1 |
| 4 | Roles, permissions and onboarding | Layer 1 |
| 5 | Design system and dashboards | Layer 1 |
| 6 | School and class management | Layer 1 |
| 7 | Study materials and file uploads | Layer 1 |
| 8 | Assignments and submissions | Layer 1 |
| 9 | Quizzes and assessments | Layer 1 |
| 10 | Attendance and notifications | Layer 1 |
| 11 | Admin dashboard and reports | Layer 1 |
| 12 | LMS testing and release | Layer 1 |
| 13 | Live session infrastructure | Layer 2 |
| 14 | Video and audio | Layer 2 |
| 15 | Screen sharing and classroom chat | Layer 2 |
| 16 | Classroom controls | Layer 2 |
| 17 | Whiteboard | Layer 2 |
| 18 | PDF annotation | Layer 2 |
| 19 | Recording and playback | Layer 2 |
| 20 | LMS and classroom integration | Integration |
| 21 | Performance and security testing | Integration |
| 22 | Regression and user acceptance testing | Integration |
| 23 | Production deployment and release | Integration |
| 24 | Future AI integration design review | Preparation only |

## Frozen decisions

| Decision | Final choice |
|----------|--------------|
| Product name | Dhiyora |
| Architecture | Modular monolith |
| Initial layers | Layer 1 + Layer 2 |
| Layer 3 | Deferred |
| Frontend | Next.js |
| Backend | NestJS |
| Database | PostgreSQL |
| ORM | Prisma |
| Authentication | Google Sign-In |
| Teacher/student identity | Shared user system |
| Video infrastructure | LiveKit |
| Whiteboard | Konva.js + Yjs |
| File storage | Google Cloud Storage |
| Development assistant | Claude Code |
| Version control | GitHub |
| Testing | Automated + manual |
| Release requirement | All mandatory tests pass |

New technologies are not introduced just because Claude suggests them. Every significant dependency
or architectural change needs a clear reason and the project owner's approval.

## Roles in the development team

- **Project owner** — decision-maker; approves plans, dependencies and merges.
- **ChatGPT** — architecture, planning, reviews and guidance.
- **Claude Code** — repository inspection, implementation, debugging and test execution.
- **GitHub** — shared source of truth (code, history, branches, pull requests, releases).
