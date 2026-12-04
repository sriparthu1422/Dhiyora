-- CreateIndex
CREATE INDEX "Enrollment_classId_status_idx" ON "Enrollment"("classId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_pending_class_email_key" ON "Invitation"("classId", "email") WHERE ("status" = 'PENDING' AND "classId" IS NOT NULL);

