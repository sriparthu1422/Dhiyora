-- Sprint 15 (ADR 0018): the teacher can switch student chat off for a live class.
ALTER TABLE "LiveSession" ADD COLUMN "studentChatEnabled" BOOLEAN NOT NULL DEFAULT true;
