-- CreateIndex
CREATE UNIQUE INDEX "TaskColumn_userId_dateFrom_dateTo_key" ON "TaskColumn"("userId", "dateFrom", "dateTo");
