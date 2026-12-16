-- MH-011 time tracking history and life areas.
-- Adds the entry source, soft delete, personal life-area titles, a history index,
-- and an exclusion constraint for completed intervals of the same user.
-- Does not delete rows, rewrite existing intervals, or stop an active timer.
--
-- Existing completed rows were checked before this migration: there were no overlaps,
-- so the exclusion constraint can be added safely.
-- Open timers stay outside the constraint (endedAt IS NULL) and are still limited to
-- one per user by TimeEntry_one_active_per_user.
--
-- Rollback:
-- ALTER TABLE "TimeEntry" DROP CONSTRAINT IF EXISTS "TimeEntry_no_overlap";
-- DROP INDEX IF EXISTS "TimeEntry_userId_deletedAt_startedAt_idx";
-- ALTER TABLE "LifeArea" DROP COLUMN IF EXISTS "titleOverridden";
-- ALTER TABLE "TimeEntry" DROP COLUMN IF EXISTS "deletedAt";
-- ALTER TABLE "TimeEntry" DROP COLUMN IF EXISTS "source";
-- DROP TYPE IF EXISTS "TimeEntrySource";

CREATE TYPE "TimeEntrySource" AS ENUM ('TIMER', 'MANUAL');

ALTER TABLE "TimeEntry" ADD COLUMN "source" "TimeEntrySource" NOT NULL DEFAULT 'TIMER';
ALTER TABLE "TimeEntry" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "LifeArea" ADD COLUMN "titleOverridden" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "TimeEntry_userId_deletedAt_startedAt_idx" ON "TimeEntry"("userId", "deletedAt", "startedAt");

CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "TimeEntry"
  ADD CONSTRAINT "TimeEntry_no_overlap"
  EXCLUDE USING gist (
    "userId" WITH =,
    tsrange("startedAt", "endedAt", '[)') WITH &&
  )
  WHERE ("deletedAt" IS NULL AND "endedAt" IS NOT NULL);
