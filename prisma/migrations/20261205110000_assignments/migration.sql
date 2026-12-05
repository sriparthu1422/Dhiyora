-- Sprint 8 (assignments and submissions): late-work setting (S8-2), a kept "late" flag on
-- submissions, and indexes for per-class assignment lists and per-assignment submission lists.

-- DropIndex
DROP INDEX "Assignment_classId_idx";

-- AlterTable
ALTER TABLE "Assignment" ADD COLUMN     "acceptLateSubmissions" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Submission" ADD COLUMN     "late" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Assignment_classId_status_dueAt_idx" ON "Assignment"("classId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "Submission_assignmentId_status_idx" ON "Submission"("assignmentId", "status");
