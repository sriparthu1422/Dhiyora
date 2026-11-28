# Git and GitHub Workflow

GitHub is the shared source of truth: code, version history, branches, pull requests and releases.

## Branching strategy

```
main
develop
 ├── feature/project-foundation
 ├── feature/google-auth
 ├── feature/database
 ├── feature/teacher-dashboard
 ├── feature/student-dashboard
 ├── feature/class-management
 ├── feature/assignments
 ├── feature/quizzes
 ├── feature/livekit
 ├── feature/whiteboard
 └── feature/recording
```

## Every feature must have

- An implementation branch.
- A pull request.
- Passing automated tests.
- A code review.
- A merge approval.

## Milestone tags

Use Git tags for completed milestones, giving stable checkpoints to return to:

- `dhiyora-foundation-v1`
- `dhiyora-lms-v1`
- `dhiyora-classroom-v1`
- `dhiyora-integrated-v1`
- `dhiyora-production-v1`
