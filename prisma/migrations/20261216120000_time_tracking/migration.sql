-- MH-010 time tracking.
-- Adds LifeArea, TimeEntry, and TimeTrackingRequest.
-- Does not change or delete existing user data.
--
-- One running timer per user is enforced by a partial unique index.
-- Prisma 6.12 cannot express WHERE "endedAt" IS NULL in schema.prisma,
-- so TimeEntry_one_active_per_user is created here, same approach as
-- ChallengePause_one_open_key.
--
-- Rollback:
-- DROP TABLE IF EXISTS "TimeTrackingRequest";
-- DROP TABLE IF EXISTS "TimeEntry";
-- DROP TABLE IF EXISTS "LifeArea";

CREATE TABLE "LifeArea" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "color" TEXT NOT NULL,
    "icon" TEXT NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LifeArea_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LifeArea_userId_key_key" ON "LifeArea"("userId", "key");
CREATE INDEX "LifeArea_userId_idx" ON "LifeArea"("userId");

ALTER TABLE "LifeArea" ADD CONSTRAINT "LifeArea_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "TimeEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "projectId" TEXT,
    "taskId" TEXT,
    "weekLocalTaskId" TEXT,
    "lifeAreaId" TEXT,
    "projectTitleSnapshot" TEXT NOT NULL DEFAULT '',
    "taskTitleSnapshot" TEXT NOT NULL DEFAULT '',
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "durationSeconds" INTEGER,
    "timeZone" TEXT NOT NULL,
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimeEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TimeEntry_userId_idempotencyKey_key" ON "TimeEntry"("userId", "idempotencyKey");
CREATE INDEX "TimeEntry_userId_startedAt_idx" ON "TimeEntry"("userId", "startedAt");
CREATE INDEX "TimeEntry_userId_endedAt_idx" ON "TimeEntry"("userId", "endedAt");
CREATE INDEX "TimeEntry_projectId_idx" ON "TimeEntry"("projectId");
CREATE INDEX "TimeEntry_taskId_idx" ON "TimeEntry"("taskId");
CREATE INDEX "TimeEntry_weekLocalTaskId_idx" ON "TimeEntry"("weekLocalTaskId");
CREATE INDEX "TimeEntry_lifeAreaId_idx" ON "TimeEntry"("lifeAreaId");
CREATE UNIQUE INDEX "TimeEntry_one_active_per_user" ON "TimeEntry"("userId") WHERE "endedAt" IS NULL;

ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_weekLocalTaskId_fkey" FOREIGN KEY ("weekLocalTaskId") REFERENCES "WeekLocalTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_lifeAreaId_fkey" FOREIGN KEY ("lifeAreaId") REFERENCES "LifeArea"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "TimeTrackingRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimeTrackingRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TimeTrackingRequest_userId_idempotencyKey_key" ON "TimeTrackingRequest"("userId", "idempotencyKey");
CREATE INDEX "TimeTrackingRequest_userId_idx" ON "TimeTrackingRequest"("userId");

ALTER TABLE "TimeTrackingRequest" ADD CONSTRAINT "TimeTrackingRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
