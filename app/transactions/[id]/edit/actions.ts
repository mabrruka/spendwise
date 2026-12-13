
"use server";

import { Prisma, TransactionType } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/require-user";

export async function updateTransaction(
    transactionId: string,
    formData: FormData,
) {
    const userId = await requireUser();

    const title = String(formData.get("title") ?? "").trim();
    const amountInput = String(formData.get("amount") ?? "").trim();
    const typeInput = String(formData.get("type") ?? "");
    const category = String(formData.get("category") ?? "").trim();
    const dateInput = String(formData.get("date") ?? "");
    const accountId = String(formData.get("accountId") ?? "");

    if (!title || !category || !accountId) {
        throw new Error("Please complete all required fields.");
    }

    if (
        typeInput !== TransactionType.INCOME &&
        typeInput !== TransactionType.EXPENSE &&
        typeInput !== TransactionType.REFUND
    ) {
        throw new Error("Invalid transaction type.");
    }

    if (!/^\d+(\.\d{1,2})?$/.test(amountInput)) {
        throw new Error(
            "Enter a valid amount with up to two decimal places.",
        );
    }

    const amount = new Prisma.Decimal(amountInput);

    if (
        amount.lte(0) ||
        amount.greaterThan("999999999999.99")
    ) {
        throw new Error("Amount is outside the supported range.");
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
        throw new Error("Enter a valid date.");
    }

    const date = new Date(`${dateInput}T12:00:00.000Z`);

    if (
        Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !== dateInput
    ) {
        throw new Error("Enter a valid date.");
    }

    await prisma.$transaction(
        async (tx) => {
            const existing = await tx.transaction.findFirst({
                where: {
                    id: transactionId,
                    userId,
                },
            });

            if (!existing) {
                throw new Error("Transaction not found.");
            }

            if (existing.type === TransactionType.TRANSFER) {
                throw new Error(
                    "Transfer transactions cannot be edited here.",
                );
            }

            const newAccount = await tx.account.findFirst({
                where: {
                    id: accountId,
                    userId,
                },
            });

            if (!newAccount) {
                throw new Error("Selected account not found.");
            }

            // Keep imported transactions linked to their
            // original statement account.
            if (
                existing.statementImportId &&
                existing.accountId !== accountId
            ) {
                throw new Error(
                    "Imported transactions cannot be moved to another account.",
                );
            }

            const oldAmount = new Prisma.Decimal(existing.amount);

            // Reverse the original transaction's balance effect.
            const reverseOldEffect =
                existing.type === TransactionType.INCOME ||
                existing.type === TransactionType.REFUND
                    ? oldAmount.negated()
                    : oldAmount;

            // Apply the updated transaction's balance effect.
            const applyNewEffect =
                typeInput === TransactionType.INCOME ||
                typeInput === TransactionType.REFUND
                    ? amount
                    : amount.negated();

            if (existing.accountId === accountId) {
                const balanceAdjustment =
                    reverseOldEffect.plus(applyNewEffect);

                await tx.account.update({
                    where: {
                        id: accountId,
                        userId,
                    },
                    data: {
                        balance: {
                            increment: balanceAdjustment,
                        },
                    },
                });
            } else {
                await tx.account.update({
                    where: {
                        id: existing.accountId,
                        userId,
                    },
                    data: {
                        balance: {
                            increment: reverseOldEffect,
                        },
                    },
                });

                await tx.account.update({
                    where: {
                        id: accountId,
                        userId,
                    },
                    data: {
                        balance: {
                            increment: applyNewEffect,
                        },
                    },
                });
            }

            await tx.transaction.update({
                where: {
                    id: existing.id,
                    userId,
                },
                data: {
                    title,
                    amount,
                    type: typeInput,
                    category,
                    date,
                    accountId,
                },
            });
        },
        {
            isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        },
    );

    revalidatePath("/");
    revalidatePath("/dashboard");
    revalidatePath("/accounts");
    revalidatePath("/transactions");
    revalidatePath("/budgets");
    revalidatePath("/analytics");
    revalidatePath("/reports");
    revalidatePath(`/transactions/${transactionId}/edit`);

    redirect("/transactions");
}
