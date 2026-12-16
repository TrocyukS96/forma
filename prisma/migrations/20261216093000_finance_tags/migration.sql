-- Finance tags and their links to transactions.
-- Existing FinanceTransaction rows are left unchanged and start without tags.
--
-- Rollback:
-- ALTER TABLE "FinanceTransactionTag" DROP CONSTRAINT IF EXISTS "FinanceTransactionTag_tagId_userId_fkey";
-- ALTER TABLE "FinanceTransactionTag" DROP CONSTRAINT IF EXISTS "FinanceTransactionTag_transactionId_userId_fkey";
-- DROP TABLE IF EXISTS "FinanceTransactionTag";
-- ALTER TABLE "FinanceTransaction" DROP CONSTRAINT IF EXISTS "FinanceTransaction_id_userId_key";
-- ALTER TABLE "FinanceTag" DROP CONSTRAINT IF EXISTS "FinanceTag_userId_fkey";
-- DROP TABLE IF EXISTS "FinanceTag";

CREATE TABLE "FinanceTag" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "titleKey" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinanceTag_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FinanceTag_userId_titleKey_key" ON "FinanceTag"("userId", "titleKey");
CREATE UNIQUE INDEX "FinanceTag_id_userId_key" ON "FinanceTag"("id", "userId");
CREATE INDEX "FinanceTag_userId_archivedAt_idx" ON "FinanceTag"("userId", "archivedAt");

ALTER TABLE "FinanceTag" ADD CONSTRAINT "FinanceTag_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "FinanceTransaction_id_userId_key" ON "FinanceTransaction"("id", "userId");

CREATE TABLE "FinanceTransactionTag" (
    "transactionId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceTransactionTag_pkey" PRIMARY KEY ("transactionId", "tagId")
);

CREATE INDEX "FinanceTransactionTag_tagId_idx" ON "FinanceTransactionTag"("tagId");
CREATE INDEX "FinanceTransactionTag_transactionId_idx" ON "FinanceTransactionTag"("transactionId");
CREATE INDEX "FinanceTransactionTag_userId_tagId_idx" ON "FinanceTransactionTag"("userId", "tagId");

ALTER TABLE "FinanceTransactionTag" ADD CONSTRAINT "FinanceTransactionTag_transactionId_userId_fkey" FOREIGN KEY ("transactionId", "userId") REFERENCES "FinanceTransaction"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "FinanceTransactionTag" ADD CONSTRAINT "FinanceTransactionTag_tagId_userId_fkey" FOREIGN KEY ("tagId", "userId") REFERENCES "FinanceTag"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
