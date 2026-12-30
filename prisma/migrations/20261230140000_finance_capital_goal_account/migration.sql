-- Existing goals remain unlinked until the owner selects a capital account.
ALTER TABLE "FinanceCapitalGoal" ADD COLUMN "accountId" TEXT;
CREATE INDEX "FinanceCapitalGoal_accountId_idx" ON "FinanceCapitalGoal"("accountId");
ALTER TABLE "FinanceCapitalGoal" ADD CONSTRAINT "FinanceCapitalGoal_accountId_fkey"
  FOREIGN KEY ("accountId") REFERENCES "FinanceAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
