"use server";

import { Prisma, TransactionType } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/require-user";

const MAX_BALANCE = new Prisma.Decimal("999999999999.99");

export async function deleteStatementImport(formData: FormData) {
    const userId = await requireUser();

    const statementId = formData.get("statementId");
    const confirmation = formData.get("confirmation");

    if (
        typeof statementId !== "string" ||
        !statementId.trim()
    ) {
        throw new Error("Invalid statement.");
    }

    if (confirmation !== "DELETE") {
        throw new Error("Deletion must be confirmed.");
    }

    const affectedAccountIds = await prisma.$transaction(
        async (tx) => {
            // Verify statement ownership.

            const statement = await tx.statementImport.findFirst({
                where: {
                    id: statementId,
                    userId,
                },
                select: {
                    id: true,
                    accountId: true,
                },
            });

            if (!statement) {
                throw new Error("Statement not found.");
            }

            // Find all transactions associated with this statement,
            // including matched transfers.

            const transactions = await tx.transaction.findMany({
                where: {
                    userId,
                    OR: [
                        {
                            statementImportId: statementId,
                        },
                        {
                            statementTransferLinks: {
                                some: {
                                    statementImportId: statementId,
                                },
                            },
                        },
                    ],
                },
                include: {
                    statementTransferLinks: {
                        include: {
                            statementImport: {
                                select: {
                                    userId: true,
                                },
                            },
                        },
                    },
                },
            });

            const balanceChanges = new Map<string, Prisma.Decimal>();

            function adjustBalance(
                accountId: string,
                amount: Prisma.Decimal,
            ) {
                const previous =
                    balanceChanges.get(accountId) ??
                    new Prisma.Decimal(0);

                balanceChanges.set(
                    accountId,
                    previous.plus(amount),
                );
            }

            for (const transaction of transactions) {
                const amount = transaction.amount;

                // Handle internal transfers separately.

                if (transaction.type === TransactionType.TRANSFER) {
                    const remainingLinks =
                        transaction.statementTransferLinks.filter(
                            (link) =>
                                link.statementImportId !== statementId,
                        );

                    if (
                        transaction.statementTransferLinks.some(
                            (link) =>
                                link.statementImport.userId !== userId,
                        )
                    ) {
                        throw new Error(
                            "Invalid transfer association.",
                        );
                    }

                    // A manually created transfer must be preserved.

                    if (!transaction.statementImportId) {
                        continue;
                    }

                    // Preserve imported transfers referenced by
                    // another statement.

                    if (remainingLinks.length > 0) {
                        if (
                            transaction.statementImportId === statementId
                        ) {
                            const remaining = remainingLinks[0];

                            await tx.transaction.update({
                                where: {
                                    id: transaction.id,
                                },
                                data: {
                                    statementImportId:
                                    remaining.statementImportId,

                                    sourceRowNumber:
                                    remaining.sourceRowNumber,
                                },
                            });
                        }

                        continue;
                    }

                    // Only delete a transfer owned by this statement.

                    if (
                        transaction.statementImportId !== statementId
                    ) {
                        continue;
                    }

                    if (!transaction.toAccountId) {
                        throw new Error(
                            "Transfer destination account is missing.",
                        );
                    }

                    // Reverse both sides of the transfer.

                    adjustBalance(
                        transaction.accountId,
                        amount,
                    );

                    adjustBalance(
                        transaction.toAccountId,
                        amount.negated(),
                    );

                    await tx.transaction.delete({
                        where: {
                            id: transaction.id,
                        },
                    });

                    continue;
                }

                // Ordinary imported transactions.

                if (
                    transaction.statementImportId !== statementId
                ) {
                    continue;
                }

                switch (transaction.type) {
                    case TransactionType.INCOME:
                    case TransactionType.REFUND:
                        adjustBalance(
                            transaction.accountId,
                            amount.negated(),
                        );
                        break;

                    case TransactionType.EXPENSE:
                        adjustBalance(
                            transaction.accountId,
                            amount,
                        );
                        break;

                    default:
                        throw new Error(
                            "Unsupported transaction type.",
                        );
                }

                await tx.transaction.delete({
                    where: {
                        id: transaction.id,
                    },
                });
            }

            // Apply the calculated balance corrections.

            for (const [accountId, change] of balanceChanges) {
                const account = await tx.account.findFirst({
                    where: {
                        id: accountId,
                        userId,
                    },
                    select: {
                        id: true,
                        balance: true,
                    },
                });

                if (!account) {
                    throw new Error(
                        "Affected account was not found.",
                    );
                }

                const newBalance = account.balance.plus(change);

                if (newBalance.abs().greaterThan(MAX_BALANCE)) {
                    throw new Error(
                        "The resulting balance exceeds the supported range.",
                    );
                }

                await tx.account.update({
                    where: {
                        id: account.id,
                    },
                    data: {
                        balance: {
                            increment: change,
                        },
                    },
                });
            }

            // Remove this statement's remaining transfer associations.

            await tx.statementTransferLink.deleteMany({
                where: {
                    statementImportId: statementId,
                },
            });

            // Remove statement metadata and its duplicate-upload hash.

            await tx.statementImport.delete({
                where: {
                    id: statementId,
                },
            });

            return [
                ...new Set([
                    statement.accountId,
                    ...balanceChanges.keys(),
                ]),
            ];
        },
        {
            isolationLevel:
            Prisma.TransactionIsolationLevel.Serializable,
            maxWait: 5000,
            timeout: 30000,
        },
    );

    // Refresh affected pages.

    for (const path of [
        "/",
        "/dashboard",
        "/accounts",
        "/transactions",
        "/transactions/import",
        "/transactions/import/history",
        "/budgets",
        "/analytics",
        "/reports",
    ]) {
        revalidatePath(path);
    }

    for (const accountId of affectedAccountIds) {
        revalidatePath(`/accounts/${accountId}`);
    }

    redirect("/transactions/import/history");
}