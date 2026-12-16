-- MH-012 weekly life-area time goals.
-- Additive only: creates LifeAreaTimeGoal and does not update TimeEntry or LifeArea rows.
--
-- Rollback:
-- ALTER TABLE "LifeAreaTimeGoal" DROP CONSTRAINT IF EXISTS "LifeAreaTimeGoal_bounds_check";
-- DROP TABLE IF EXISTS "LifeAreaTimeGoal";

CREATE TABLE "LifeAreaTimeGoal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "lifeAreaId" TEXT NOT NULL,
    "minSeconds" INTEGER,
    "maxSeconds" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LifeAreaTimeGoal_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LifeAreaTimeGoal_userId_lifeAreaId_key" ON "LifeAreaTimeGoal"("userId", "lifeAreaId");
CREATE INDEX "LifeAreaTimeGoal_lifeAreaId_idx" ON "LifeAreaTimeGoal"("lifeAreaId");

ALTER TABLE "LifeAreaTimeGoal"
  ADD CONSTRAINT "LifeAreaTimeGoal_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LifeAreaTimeGoal"
  ADD CONSTRAINT "LifeAreaTimeGoal_lifeAreaId_fkey"
  FOREIGN KEY ("lifeAreaId") REFERENCES "LifeArea"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LifeAreaTimeGoal"
  ADD CONSTRAINT "LifeAreaTimeGoal_bounds_check"
  CHECK (
    ("minSeconds" IS NOT NULL OR "maxSeconds" IS NOT NULL)
    AND ("minSeconds" IS NULL OR ("minSeconds" >= 0 AND "minSeconds" <= 604800))
    AND ("maxSeconds" IS NULL OR ("maxSeconds" >= 0 AND "maxSeconds" <= 604800))
    AND ("minSeconds" IS NULL OR "maxSeconds" IS NULL OR "maxSeconds" >= "minSeconds")
  );
