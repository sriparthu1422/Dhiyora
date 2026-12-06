-- Classroom controls (Sprint 16, ADR 0019).

-- AlterEnum (PostgreSQL 12+ allows several values in one migration)
ALTER TYPE "LiveSessionEventType" ADD VALUE 'HAND_RAISED';
ALTER TYPE "LiveSessionEventType" ADD VALUE 'HAND_LOWERED';
ALTER TYPE "LiveSessionEventType" ADD VALUE 'PARTICIPANT_MUTED';
ALTER TYPE "LiveSessionEventType" ADD VALUE 'PERMISSIONS_CHANGED';
ALTER TYPE "LiveSessionEventType" ADD VALUE 'PARTICIPANT_READMITTED';

-- AlterTable
ALTER TABLE "LiveSessionParticipant" ADD COLUMN     "blockedAt" TIMESTAMP(3),
ADD COLUMN     "blockedById" TEXT,
ADD COLUMN     "cameraAllowed" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "chatAllowed" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "handRaisedAt" TIMESTAMP(3),
ADD COLUMN     "microphoneAllowed" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "screenShareAllowed" BOOLEAN NOT NULL DEFAULT false;

-- AddForeignKey
ALTER TABLE "LiveSessionParticipant" ADD CONSTRAINT "LiveSessionParticipant_blockedById_fkey" FOREIGN KEY ("blockedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;