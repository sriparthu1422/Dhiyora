-- Sprint 11 — admin dashboard and reports (ADR 0013).
-- S11-5: a school's default for "approve students before they join" on new classes.
-- S11-6: index for the platform-wide audit log, newest first.

-- AlterTable
ALTER TABLE "School" ADD COLUMN     "defaultJoinRequiresApproval" BOOLEAN NOT NULL DEFAULT true;

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");
