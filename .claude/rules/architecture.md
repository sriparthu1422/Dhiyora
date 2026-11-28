# Architecture Rules

## Core decision

Build Dhiyora as a **modular monolith** initially, with **separately managed real-time media
infrastructure** (LiveKit). Do not introduce many independent microservices, Kubernetes or complicated
infrastructure for the first release.

## Architecture rules

- Use a modular monolith initially.
- Keep frontend and backend responsibilities separate.
- Use reusable components.
- Follow TypeScript strict mode.
- Validate API inputs.
- Use database transactions where appropriate.
- Implement server-side authorization.
- Enforce school-level data isolation.
- Never expose secrets in frontend code.
- Keep external integrations behind service interfaces.
- Document significant architecture decisions (in `docs/decisions/`).

## Expected repository structure

```
dhiyora/
├── apps/
│   ├── web/                 # Next.js
│   │   ├── app/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── lib/
│   │   └── public/
│   └── api/                 # NestJS
│       └── src/
│           ├── auth/
│           ├── users/
│           ├── schools/
│           ├── teachers/
│           ├── students/
│           ├── classes/
│           ├── assignments/
│           ├── quizzes/
│           ├── files/
│           └── notifications/
├── packages/
│   ├── ui/
│   ├── types/
│   ├── validation/
│   └── config/
├── docs/
│   ├── architecture/
│   ├── database/
│   ├── api/
│   ├── testing/
│   └── decisions/
├── prisma/
├── .claude/
├── .env.example
├── package.json
├── pnpm-workspace.yaml
├── turbo.json
├── CLAUDE.md
└── README.md
```

## Integrated system architecture

```
DHIYORA WEB APPLICATION   — Next.js · React · TypeScript — Teacher · Student · Admin
NESTJS BACKEND            — Authentication · Authorization · REST APIs
  LAYER 1 (LMS)           — Users, Schools, Classes, Assignments, Quizzes, Attendance, Results
  LAYER 2 (Classroom)     — Live sessions, Video/Audio, Screen sharing, Chat, Whiteboard, Recording
SHARED INFRASTRUCTURE     — PostgreSQL · Redis · Cloud Storage · WebSockets
EXTERNAL REAL-TIME MEDIA  — LiveKit + WebRTC (video, audio and media recording)
```

Both layers share **one backend and one common identity system**. Teacher, Student and Admin are
separate experiences using the same authentication, database and backend.

## Multi-tenancy

- Support multiple schools from the beginning, even if the first pilot uses one institution.
- Every school-owned record has tenant ownership and access restrictions, so one institution cannot see
  another institution's records.

## Layer 1 database entities

User, ExternalAccount, Session, Role, Permission, School, TeacherProfile, StudentProfile, Class,
Subject, Enrollment, Assignment, Submission, Quiz, Question, QuizAttempt, Result, File, Attendance,
Notification, AuditLog.

Key relationships:
- `User` → ExternalAccount, Session, TeacherProfile, StudentProfile
- `School` → Teachers, Students, Classes
- `Class` → Subjects, Enrollments, Assignments, Quizzes, Attendance

## Layer 2 database entities

LiveSession, LiveSessionParticipant, LiveSessionEvent, ClassroomMessage, WhiteboardDocument,
WhiteboardSnapshot, Recording, RecordingAccess.

Relationship: `School` → `Class` → `Scheduled Live Session` → Teacher, Enrolled Students, Classroom
Chat, Whiteboard, Recording. **Every live session must be linked to an existing Dhiyora class.**

## Cross-layer data sharing

Student joining a live class — the backend must verify, in order:
1. The student is authenticated.
2. The student belongs to Dhiyora.
3. The student is enrolled in the relevant class.
4. The live session belongs to that class.
5. The session is currently joinable.
6. The student has permission to participate.

Only then does the backend issue a LiveKit token.

After a recording finishes:
1. LiveKit reports the recording status.
2. The backend validates the session.
3. Recording metadata is saved.
4. The teacher can publish it.
5. Enrolled students can access it.
6. Unauthorized users cannot access it.

## AI readiness

Follow the five architectural decisions in `ai-restrictions.md` (stable IDs, domain events, separated
domain logic, preserved content metadata, API contracts).
