-- Custom finance categories and per-user overrides of standard categories.
-- Existing FinanceTransaction.category and expenseCategory values are left unchanged.
--
-- Rollback:
-- ALTER TABLE "FinanceCategory" DROP CONSTRAINT IF EXISTS "FinanceCategory_userId_fkey";
-- DROP TABLE IF EXISTS "FinanceCategory";

CREATE TABLE "FinanceCategory" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "titleKey" TEXT NOT NULL,
    "titleOverridden" BOOLEAN NOT NULL DEFAULT true,
    "type" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "icon" TEXT NOT NULL,
    "systemKey" TEXT,
    "archivedAt" TIMESTAMP(3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinanceCategory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FinanceCategory_userId_type_archivedAt_idx" ON "FinanceCategory"("userId", "type", "archivedAt");

CREATE UNIQUE INDEX "FinanceCategory_userId_key_key" ON "FinanceCategory"("userId", "key");

CREATE UNIQUE INDEX "FinanceCategory_userId_type_titleKey_key" ON "FinanceCategory"("userId", "type", "titleKey");

ALTER TABLE "FinanceCategory" ADD CONSTRAINT "FinanceCategory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
