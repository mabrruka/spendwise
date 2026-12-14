-- CreateTable
CREATE TABLE "StatementTransferLink" (
    "id" TEXT NOT NULL,
    "statementImportId" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "sourceRowNumber" INTEGER NOT NULL,
    "direction" TEXT NOT NULL,

    CONSTRAINT "StatementTransferLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StatementTransferLink_statementImportId_sourceRowNumber_key" ON "StatementTransferLink"("statementImportId", "sourceRowNumber");

-- CreateIndex
CREATE UNIQUE INDEX "StatementTransferLink_transactionId_direction_key" ON "StatementTransferLink"("transactionId", "direction");

-- AddForeignKey
ALTER TABLE "StatementTransferLink" ADD CONSTRAINT "StatementTransferLink_statementImportId_fkey" FOREIGN KEY ("statementImportId") REFERENCES "StatementImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatementTransferLink" ADD CONSTRAINT "StatementTransferLink_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;
