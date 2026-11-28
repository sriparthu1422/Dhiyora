# Technology Stack — Dhiyora v1

Use only the approved stack. Do not add technologies outside this list without a clear reason and the
project owner's approval.

| Component | Selected technology |
|-----------|---------------------|
| Frontend | Next.js + React |
| Programming language | TypeScript |
| Styling | Tailwind CSS |
| UI components | shadcn/ui |
| Frontend state | Zustand |
| Server state | TanStack Query |
| Forms | React Hook Form + Zod |
| Backend | NestJS + Node.js |
| API | REST |
| Database | PostgreSQL |
| ORM | Prisma |
| Cache | Redis |
| Background jobs | BullMQ |
| Authentication | Google Identity Services / OIDC |
| Sessions | Secure HttpOnly cookies |
| File storage | Google Cloud Storage |
| Video infrastructure | LiveKit |
| Media protocol | WebRTC |
| Real-time events | WebSocket |
| Whiteboard | Canvas + Konva.js |
| Collaborative synchronization | Yjs |
| PDF rendering | PDF.js |
| Video recording | LiveKit Egress |
| Video processing | FFmpeg |
| Testing | Jest + Vitest + Playwright |
| API testing | Supertest |
| Load testing | k6 |
| Version control | Git + GitHub |
| AI-assisted development | Claude Code |
| CI/CD | GitHub Actions |
| Containers | Docker |
| Deployment | Managed cloud services |
| CDN and security | Cloudflare |
| Monitoring | Sentry + OpenTelemetry |
| Monorepo | pnpm + Turborepo |

## Why these choices

- Next.js provides the web application and user interfaces.
- NestJS provides a structured backend.
- PostgreSQL stores all educational and classroom data.
- Redis and BullMQ handle asynchronous jobs.
- LiveKit manages live audio/video rooms and recording (Egress records rooms or tracks to MP4/HLS).
- Yjs provides the foundation for synchronized collaborative whiteboarding.
- Claude Code assists with implementation, debugging and testing.

## Dependency policy

- Avoid unnecessary dependencies.
- Every significant dependency or architectural change requires a clear reason and owner approval.
- Report every dependency added in the feature final report.
