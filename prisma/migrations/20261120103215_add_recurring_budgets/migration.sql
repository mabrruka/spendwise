-- CreateTable
CREATE TABLE "RecurringBudget" (
    "id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "startMonth" DATE NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "RecurringBudget_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecurringBudget_userId_isActive_startMonth_idx" ON "RecurringBudget"("userId", "isActive", "startMonth");

-- CreateIndex
CREATE UNIQUE INDEX "RecurringBudget_userId_category_key" ON "RecurringBudget"("userId", "category");

-- AddForeignKey
ALTER TABLE "RecurringBudget" ADD CONSTRAINT "RecurringBudget_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
