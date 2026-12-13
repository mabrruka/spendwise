
"use server";

import { Prisma, TransactionType } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/require-user";

export async function deleteTransaction(
    transactionId: string,
    formData: FormData,
) {
    const userId = await requireUser();

    const confirmation = String(
        formData.get("confirmation") ?? "",
    );

    if (confirmation !== "DELETE") {
        throw new Error("Deletion was not confirmed.");
    }

    await prisma.$transaction(
        async (tx) => {
            const transaction = await tx.transaction.findFirst({
                where: {
                    id: transactionId,
                    userId,
                },
            });

            if (!transaction) {
                throw new Error("Transaction not found.");
            }

            if (transaction.type === TransactionType.TRANSFER) {
                throw new Error(
                    "Transfer transactions cannot be deleted here.",
                );
            }

            const amount = new Prisma.Decimal(transaction.amount);

            // Reverse the transaction's original balance effect.
            // Income and refunds increased the account balance.
            // Expenses decreased the account balance.
            const balanceAdjustment =
                transaction.type === TransactionType.INCOME ||
                transaction.type === TransactionType.REFUND
                    ? amount.negated()
                    : amount;

            await tx.account.update({
                where: {
                    id: transaction.accountId,
                    userId,
                },
                data: {
                    balance: {
                        increment: balanceAdjustment,
                    },
                },
            });

            await tx.transaction.delete({
                where: {
                    id: transaction.id,
                    userId,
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

    redirect("/transactions");
}
