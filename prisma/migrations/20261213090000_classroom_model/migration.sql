-- Sprint 13 (S13-1, ADR 0016): the Layer 2 (Dhiyora Classroom) data model, Phase 2.1.
-- Every live session belongs to an existing class. School ownership is enforced with composite
-- foreign keys that include "schoolId", as in Layer 1 (ADR 0004). New tables only.

-- CreateEnum
CREATE TYPE "LiveSessionStatus" AS ENUM ('SCHEDULED', 'LIVE', 'ENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LiveSessionEndReason" AS ENUM ('HOST_ENDED', 'ROOM_EMPTY');

-- CreateEnum
CREATE TYPE "LiveParticipantRole" AS ENUM ('HOST', 'STUDENT');

-- CreateEnum
CREATE TYPE "LiveSessionEventType" AS ENUM ('SCHEDULED', 'UPDATED', 'CANCELLED', 'STARTED', 'ENDED', 'PARTICIPANT_JOINED', 'PARTICIPANT_LEFT', 'PARTICIPANT_REMOVED');

-- CreateEnum
CREATE TYPE "RecordingStatus" AS ENUM ('RECORDING', 'PROCESSING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "RecordingVisibility" AS ENUM ('PRIVATE', 'CLASS');

-- CreateTable
CREATE TABLE "LiveSession" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "hostId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "scheduledStartAt" TIMESTAMP(3) NOT NULL,
    "scheduledEndAt" TIMESTAMP(3) NOT NULL,
    "status" "LiveSessionStatus" NOT NULL DEFAULT 'SCHEDULED',
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "endReason" "LiveSessionEndReason",
    "cancelledAt" TIMESTAMP(3),
    "roomName" TEXT NOT NULL,
    "recordingEnabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiveSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiveSessionParticipant" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "liveSessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "LiveParticipantRole" NOT NULL,
    "firstJoinedAt" TIMESTAMP(3),
    "lastLeftAt" TIMESTAMP(3),
    "activeSid" TEXT,
    "activeSince" TIMESTAMP(3),
    "totalSeconds" INTEGER NOT NULL DEFAULT 0,
    "joinCount" INTEGER NOT NULL DEFAULT 0,
    "removedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LiveSessionParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiveSessionEvent" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "liveSessionId" TEXT NOT NULL,
    "type" "LiveSessionEventType" NOT NULL,
    "actorId" TEXT,
    "data" JSONB NOT NULL DEFAULT '{}',
    "externalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LiveSessionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClassroomMessage" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "liveSessionId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),
    "deletedById" TEXT,

    CONSTRAINT "ClassroomMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhiteboardDocument" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "liveSessionId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "state" BYTEA,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhiteboardDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhiteboardSnapshot" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "state" BYTEA NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhiteboardSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Recording" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "liveSessionId" TEXT NOT NULL,
    "egressId" TEXT,
    "storageKey" TEXT,
    "status" "RecordingStatus" NOT NULL DEFAULT 'RECORDING',
    "visibility" "RecordingVisibility" NOT NULL DEFAULT 'PRIVATE',
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "durationSeconds" INTEGER,
    "sizeBytes" BIGINT,
    "failureReason" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Recording_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecordingAccess" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "recordingId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "lastPositionSeconds" INTEGER NOT NULL DEFAULT 0,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "firstViewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastViewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecordingAccess_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LiveSession_roomName_key" ON "LiveSession"("roomName");

-- CreateIndex
CREATE INDEX "LiveSession_schoolId_idx" ON "LiveSession"("schoolId");

-- CreateIndex
CREATE INDEX "LiveSession_classId_scheduledStartAt_idx" ON "LiveSession"("classId", "scheduledStartAt");

-- CreateIndex
CREATE INDEX "LiveSession_status_scheduledStartAt_idx" ON "LiveSession"("status", "scheduledStartAt");

-- CreateIndex
CREATE UNIQUE INDEX "LiveSession_id_schoolId_key" ON "LiveSession"("id", "schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "LiveSession_one_live_per_class_key" ON "LiveSession"("classId") WHERE ("status" = 'LIVE');

-- CreateIndex
CREATE INDEX "LiveSessionParticipant_schoolId_idx" ON "LiveSessionParticipant"("schoolId");

-- CreateIndex
CREATE INDEX "LiveSessionParticipant_userId_idx" ON "LiveSessionParticipant"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "LiveSessionParticipant_liveSessionId_userId_key" ON "LiveSessionParticipant"("liveSessionId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "LiveSessionEvent_externalId_key" ON "LiveSessionEvent"("externalId");

-- CreateIndex
CREATE INDEX "LiveSessionEvent_liveSessionId_createdAt_idx" ON "LiveSessionEvent"("liveSessionId", "createdAt");

-- CreateIndex
CREATE INDEX "LiveSessionEvent_schoolId_idx" ON "LiveSessionEvent"("schoolId");

-- CreateIndex
CREATE INDEX "ClassroomMessage_liveSessionId_createdAt_idx" ON "ClassroomMessage"("liveSessionId", "createdAt");

-- CreateIndex
CREATE INDEX "ClassroomMessage_schoolId_idx" ON "ClassroomMessage"("schoolId");

-- CreateIndex
CREATE INDEX "WhiteboardDocument_liveSessionId_idx" ON "WhiteboardDocument"("liveSessionId");

-- CreateIndex
CREATE INDEX "WhiteboardDocument_schoolId_idx" ON "WhiteboardDocument"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "WhiteboardDocument_id_schoolId_key" ON "WhiteboardDocument"("id", "schoolId");

-- CreateIndex
CREATE INDEX "WhiteboardSnapshot_documentId_createdAt_idx" ON "WhiteboardSnapshot"("documentId", "createdAt");

-- CreateIndex
CREATE INDEX "WhiteboardSnapshot_schoolId_idx" ON "WhiteboardSnapshot"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "Recording_egressId_key" ON "Recording"("egressId");

-- CreateIndex
CREATE UNIQUE INDEX "Recording_storageKey_key" ON "Recording"("storageKey");

-- CreateIndex
CREATE INDEX "Recording_classId_status_idx" ON "Recording"("classId", "status");

-- CreateIndex
CREATE INDEX "Recording_liveSessionId_idx" ON "Recording"("liveSessionId");

-- CreateIndex
CREATE INDEX "Recording_schoolId_idx" ON "Recording"("schoolId");

-- CreateIndex
CREATE UNIQUE INDEX "Recording_id_schoolId_key" ON "Recording"("id", "schoolId");

-- CreateIndex
CREATE INDEX "RecordingAccess_schoolId_idx" ON "RecordingAccess"("schoolId");

-- CreateIndex
CREATE INDEX "RecordingAccess_userId_idx" ON "RecordingAccess"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "RecordingAccess_recordingId_userId_key" ON "RecordingAccess"("recordingId", "userId");

-- AddForeignKey
ALTER TABLE "LiveSession" ADD CONSTRAINT "LiveSession_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveSession" ADD CONSTRAINT "LiveSession_classId_schoolId_fkey" FOREIGN KEY ("classId", "schoolId") REFERENCES "Class"("id", "schoolId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveSession" ADD CONSTRAINT "LiveSession_hostId_schoolId_fkey" FOREIGN KEY ("hostId", "schoolId") REFERENCES "TeacherProfile"("id", "schoolId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveSessionParticipant" ADD CONSTRAINT "LiveSessionParticipant_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveSessionParticipant" ADD CONSTRAINT "LiveSessionParticipant_liveSessionId_schoolId_fkey" FOREIGN KEY ("liveSessionId", "schoolId") REFERENCES "LiveSession"("id", "schoolId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveSessionParticipant" ADD CONSTRAINT "LiveSessionParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveSessionEvent" ADD CONSTRAINT "LiveSessionEvent_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveSessionEvent" ADD CONSTRAINT "LiveSessionEvent_liveSessionId_schoolId_fkey" FOREIGN KEY ("liveSessionId", "schoolId") REFERENCES "LiveSession"("id", "schoolId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LiveSessionEvent" ADD CONSTRAINT "LiveSessionEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassroomMessage" ADD CONSTRAINT "ClassroomMessage_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassroomMessage" ADD CONSTRAINT "ClassroomMessage_liveSessionId_schoolId_fkey" FOREIGN KEY ("liveSessionId", "schoolId") REFERENCES "LiveSession"("id", "schoolId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassroomMessage" ADD CONSTRAINT "ClassroomMessage_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassroomMessage" ADD CONSTRAINT "ClassroomMessage_deletedById_fkey" FOREIGN KEY ("deletedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhiteboardDocument" ADD CONSTRAINT "WhiteboardDocument_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhiteboardDocument" ADD CONSTRAINT "WhiteboardDocument_liveSessionId_schoolId_fkey" FOREIGN KEY ("liveSessionId", "schoolId") REFERENCES "LiveSession"("id", "schoolId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhiteboardSnapshot" ADD CONSTRAINT "WhiteboardSnapshot_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhiteboardSnapshot" ADD CONSTRAINT "WhiteboardSnapshot_documentId_schoolId_fkey" FOREIGN KEY ("documentId", "schoolId") REFERENCES "WhiteboardDocument"("id", "schoolId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhiteboardSnapshot" ADD CONSTRAINT "WhiteboardSnapshot_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recording" ADD CONSTRAINT "Recording_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recording" ADD CONSTRAINT "Recording_classId_schoolId_fkey" FOREIGN KEY ("classId", "schoolId") REFERENCES "Class"("id", "schoolId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recording" ADD CONSTRAINT "Recording_liveSessionId_schoolId_fkey" FOREIGN KEY ("liveSessionId", "schoolId") REFERENCES "LiveSession"("id", "schoolId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecordingAccess" ADD CONSTRAINT "RecordingAccess_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecordingAccess" ADD CONSTRAINT "RecordingAccess_recordingId_schoolId_fkey" FOREIGN KEY ("recordingId", "schoolId") REFERENCES "Recording"("id", "schoolId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecordingAccess" ADD CONSTRAINT "RecordingAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
