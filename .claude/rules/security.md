# Security, Authentication and Authorization

## Authentication (mandatory)

All teacher and student accounts use **Google Sign-In**.

Workflow: User → Dhiyora Login → Google Sign-In → Google Identity Services → Backend verification →
Find or create Dhiyora account → Role and onboarding checks (Teacher / Student / Admin).

Requirements:
- Google OIDC authentication.
- Google subject ID storage.
- Secure application sessions using **HttpOnly cookies**.
- Session expiration and revocation.
- Logout (revoked sessions cannot access protected APIs).
- Role-based access control.
- Account suspension.
- School membership verification.
- Protected API endpoints.

## Access policy

- Students do **not** receive unrestricted access just because they authenticate with Google.
  Support school-approved enrollment, teacher invitations and class codes.
- For younger students, an appropriate school-approved account and consent process must be established
  before launching publicly.

## Authorization

- Implement server-side authorization for every protected operation.
- The server must enforce permissions. **Hiding a button in the frontend is not sufficient.**
- Enforce school-level (tenant) data isolation on every school-owned record.

## Secrets

- Never hardcode secrets.
- Never expose secrets in frontend code.
- **Never expose LiveKit API secrets in the browser.** The backend generates room-specific,
  short-lived participant tokens with appropriate permissions.

## Files and recordings

- Use signed URLs and authorization checks. Do not expose private bucket objects publicly.
- Validate uploaded files (file upload restrictions).
- Recording access is restricted to authorized users.
- Before enabling recording: participant notice, school consent, privacy controls and recording
  retention policies are required.

## Integrity

- Quizzes: server-side timing, attempt limits, grading rules and submission integrity — do not trust
  browser-side calculations.
- Chat history is persisted in PostgreSQL, not held only in WebSocket memory.

## Security tests that must be covered

Expired sessions · Unauthorized API requests · File upload restrictions · SQL injection attempts ·
Cross-site scripting · Cross-site request forgery · Rate limiting · WebSocket authentication ·
Recording access control · Backup and recovery.

Every feature implementation plan must identify its security and authorization implications.
