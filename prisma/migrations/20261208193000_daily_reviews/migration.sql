-- CreateEnum
CREATE TYPE "DailyReviewStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "DailyReviewTaskSource" AS ENUM ('GLOBAL', 'LOCAL');

-- CreateEnum
CREATE TYPE "DailyReviewTaskStatus" AS ENUM ('PLANNED', 'COMPLETED', 'INCOMPLETE', 'TRANSFERRED', 'REMOVED');

-- CreateEnum
CREATE TYPE "DailyReviewReason" AS ENUM ('OVERPLANNING', 'UNPLANNED_EVENTS', 'UNDERESTIMATED_COMPLEXITY', 'LOW_ENERGY', 'DISTRACTIONS', 'PRIORITY_CHANGED', 'EXTERNAL_DEPENDENCY', 'OTHER');

-- CreateTable
CREATE TABLE "DailyReview" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "weekColumnId" TEXT,
    "weekColumnIdSnapshot" TEXT NOT NULL,
    "weekTitleSnapshot" TEXT NOT NULL,
    "weekDateFrom" DATE NOT NULL,
    "weekDateTo" DATE NOT NULL,
    "date" DATE NOT NULL,
    "timeZone" TEXT NOT NULL,
    "status" "DailyReviewStatus" NOT NULL DEFAULT 'OPEN',
    "historyAvailable" BOOLEAN NOT NULL DEFAULT true,
    "planSeeded" BOOLEAN NOT NULL DEFAULT false,
    "plannedCount" INTEGER,
    "completedCount" INTEGER,
    "incompleteCount" INTEGER,
    "transferredCount" INTEGER,
    "removedCount" INTEGER,
    "completionPercentage" INTEGER,
    "comment" TEXT NOT NULL DEFAULT '',
    "reasons" "DailyReviewReason"[] NOT NULL DEFAULT ARRAY[]::"DailyReviewReason"[],
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyReviewTask" (
    "id" TEXT NOT NULL,
    "dailyReviewId" TEXT NOT NULL,
    "sourceType" "DailyReviewTaskSource" NOT NULL,
    "sourceTaskId" TEXT NOT NULL,
    "titleSnapshot" TEXT NOT NULL,
    "projectIdSnapshot" TEXT,
    "projectNameSnapshot" TEXT,
    "prioritySnapshot" TEXT,
    "status" "DailyReviewTaskStatus" NOT NULL DEFAULT 'PLANNED',
    "plannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "transferredAt" TIMESTAMP(3),
    "transferredToDate" DATE,
    "removedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyReviewTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DailyReview_userId_date_idx" ON "DailyReview"("userId", "date");

-- CreateIndex
CREATE INDEX "DailyReview_userId_status_idx" ON "DailyReview"("userId", "status");

-- CreateIndex
CREATE INDEX "DailyReview_weekColumnId_idx" ON "DailyReview"("weekColumnId");

-- CreateIndex
CREATE UNIQUE INDEX "DailyReview_userId_weekColumnIdSnapshot_date_key" ON "DailyReview"("userId", "weekColumnIdSnapshot", "date");

-- CreateIndex
CREATE INDEX "DailyReviewTask_sourceType_sourceTaskId_idx" ON "DailyReviewTask"("sourceType", "sourceTaskId");

-- CreateIndex
CREATE INDEX "DailyReviewTask_dailyReviewId_status_idx" ON "DailyReviewTask"("dailyReviewId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "DailyReviewTask_dailyReviewId_sourceType_sourceTaskId_key" ON "DailyReviewTask"("dailyReviewId", "sourceType", "sourceTaskId");

-- AddForeignKey
ALTER TABLE "DailyReview" ADD CONSTRAINT "DailyReview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyReview" ADD CONSTRAINT "DailyReview_weekColumnId_fkey" FOREIGN KEY ("weekColumnId") REFERENCES "TaskColumn"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyReviewTask" ADD CONSTRAINT "DailyReviewTask_dailyReviewId_fkey" FOREIGN KEY ("dailyReviewId") REFERENCES "DailyReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;
