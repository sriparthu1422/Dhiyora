-- Sprint 9 (quizzes and assessments): marks per question on each attempt (S9-1), at most one
-- attempt in progress per student and quiz (S9-3), and indexes for per-class quiz lists and
-- per-quiz attempt lists.

-- DropIndex
DROP INDEX "Quiz_classId_idx";

-- AlterTable
ALTER TABLE "QuizAttempt" ADD COLUMN     "questionMarks" JSONB;

-- CreateIndex
CREATE INDEX "Quiz_classId_status_idx" ON "Quiz"("classId", "status");

-- CreateIndex
CREATE INDEX "QuizAttempt_quizId_status_idx" ON "QuizAttempt"("quizId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "QuizAttempt_one_in_progress_key" ON "QuizAttempt"("quizId", "studentId") WHERE ("status" = 'IN_PROGRESS');

