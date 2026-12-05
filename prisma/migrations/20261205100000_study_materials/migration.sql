-- DropIndex
DROP INDEX "File_classId_idx";

-- AlterTable
ALTER TABLE "File" ADD COLUMN     "description" TEXT,
ADD COLUMN     "downloadable" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "subjectId" TEXT,
ADD COLUMN     "title" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "File_classId_purpose_idx" ON "File"("classId", "purpose");

-- CreateIndex
CREATE INDEX "File_subjectId_idx" ON "File"("subjectId");

-- AddForeignKey
ALTER TABLE "File" ADD CONSTRAINT "File_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

