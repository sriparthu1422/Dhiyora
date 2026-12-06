-- AlterEnum
ALTER TYPE "FilePurpose" ADD VALUE 'WHITEBOARD_IMAGE';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LiveSessionEventType" ADD VALUE 'WHITEBOARD_SETTINGS_CHANGED';
ALTER TYPE "LiveSessionEventType" ADD VALUE 'WHITEBOARD_SAVED';
ALTER TYPE "LiveSessionEventType" ADD VALUE 'WHITEBOARD_RESTORED';

-- DropIndex
DROP INDEX "WhiteboardDocument_liveSessionId_idx";

-- AlterTable
ALTER TABLE "LiveSession" ADD COLUMN     "studentsCanDraw" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "LiveSessionParticipant" ADD COLUMN     "whiteboardAllowed" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "WhiteboardDocument" ADD COLUMN     "epoch" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "seq" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "WhiteboardUpdate" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhiteboardUpdate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhiteboardClient" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "clientId" BIGINT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhiteboardClient_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WhiteboardUpdate_schoolId_idx" ON "WhiteboardUpdate"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "WhiteboardUpdate_documentId_seq_key" ON "WhiteboardUpdate"("documentId", "seq");

-- CreateIndex
CREATE INDEX "WhiteboardClient_documentId_userId_idx" ON "WhiteboardClient"("documentId", "userId");

-- CreateIndex
CREATE INDEX "WhiteboardClient_schoolId_idx" ON "WhiteboardClient"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "WhiteboardClient_documentId_clientId_key" ON "WhiteboardClient"("documentId", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "WhiteboardDocument_liveSessionId_schoolId_key" ON "WhiteboardDocument"("liveSessionId", "schoolId");

-- AddForeignKey
ALTER TABLE "WhiteboardUpdate" ADD CONSTRAINT "WhiteboardUpdate_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhiteboardUpdate" ADD CONSTRAINT "WhiteboardUpdate_documentId_schoolId_fkey" FOREIGN KEY ("documentId", "schoolId") REFERENCES "WhiteboardDocument"("id", "schoolId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhiteboardUpdate" ADD CONSTRAINT "WhiteboardUpdate_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhiteboardClient" ADD CONSTRAINT "WhiteboardClient_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhiteboardClient" ADD CONSTRAINT "WhiteboardClient_documentId_schoolId_fkey" FOREIGN KEY ("documentId", "schoolId") REFERENCES "WhiteboardDocument"("id", "schoolId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhiteboardClient" ADD CONSTRAINT "WhiteboardClient_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

