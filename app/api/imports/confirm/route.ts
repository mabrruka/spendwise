import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { Prisma, TransactionType } from "@prisma/client";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

import {
    parseBankStatement,
    BankStatementParseError,
} from "@/lib/imports/parse-bank-statement";

import {
    resolveTransferAccounts,
    findPotentialTransferMatches,
    TransferResolutionError,
} from "@/lib/imports/resolve-transfer";

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_REVIEW_SIZE = 2 * 1024 * 1024;
const MAX_REQUEST_SIZE =
    MAX_FILE_SIZE + MAX_REVIEW_SIZE + 64 * 1024;

const MAX_BALANCE = new Prisma.Decimal("999999999999.99");

const INCOME_CATEGORIES = [
    "Salary",
    "Freelance",
    "Business",
    "Investments",
    "Gifts",
    "Other Income",
];

const EXPENSE_CATEGORIES = [
    "Groceries",
    "Shopping",
    "Food & Dining",
    "Transportation",
    "Bills & Utilities",
    "Entertainment",
    "Healthcare",
    "Housing",
    "Other Expense",
];

const CATEGORIES: Record<TransactionType, string[]> = {
    INCOME: INCOME_CATEGORIES,
    EXPENSE: EXPENSE_CATEGORIES,
    REFUND: EXPENSE_CATEGORIES,
    TRANSFER: ["Transfer"],
};

type ReviewedTransaction = {
    rowNumber: number;
    type: TransactionType;
    category: string;
    relatedAccountId: string;
    transferAction: string;
    existingTransferId: string;
};

class ImportConfirmationError extends Error {
    constructor(
        message: string,
        public readonly status: number = 400,
    ) {
        super(message);
        this.name = "ImportConfirmationError";
    }
}

function errorResponse(message: string, status: number) {
    return NextResponse.json(
        { success: false, error: message },
        {
            status,
            headers: {
                "Cache-Control": "private, no-store",
            },
        },
    );
}

function validateReviewedTransactions(
    input: unknown,
    expectedCount: number,
): Map<number, ReviewedTransaction> {
    if (!Array.isArray(input) || input.length !== expectedCount) {
        throw new ImportConfirmationError(
            "Reviewed transactions do not match the statement.",
        );
    }

    const reviewedMap = new Map<number, ReviewedTransaction>();

    for (const item of input) {
        if (
            typeof item !== "object" ||
            item === null ||
            Array.isArray(item)
        ) {
            throw new ImportConfirmationError(
                "Invalid reviewed transaction.",
            );
        }

        const {
            rowNumber,
            type,
            category,
            relatedAccountId,
            transferAction,
            existingTransferId,
        } = item;

        if (
            typeof rowNumber !== "number" ||
            !Number.isSafeInteger(rowNumber) ||
            rowNumber < 2 ||
            rowNumber > expectedCount + 1 ||
            reviewedMap.has(rowNumber)
        ) {
            throw new ImportConfirmationError(
                "Invalid or duplicate transaction row.",
            );
        }

        if (
            type !== TransactionType.INCOME &&
            type !== TransactionType.EXPENSE &&
            type !== TransactionType.REFUND &&
            type !== TransactionType.TRANSFER
        ) {
            throw new ImportConfirmationError(
                `Row ${rowNumber}: Invalid transaction type.`,
            );
        }

        if (
            typeof category !== "string" ||
            !CATEGORIES[type as TransactionType].includes(category)
        ) {
            throw new ImportConfirmationError(
                `Row ${rowNumber}: Invalid category.`,
            );
        }

        if (type === TransactionType.TRANSFER) {
            if (
                typeof relatedAccountId !== "string" ||
                !relatedAccountId.trim()
            ) {
                throw new ImportConfirmationError(
                    `Row ${rowNumber}: Select a related account.`,
                );
            }

            if (
                transferAction !== "CREATE" &&
                transferAction !== "MATCH"
            ) {
                throw new ImportConfirmationError(
                    `Row ${rowNumber}: Resolve the transfer before importing.`,
                );
            }

            if (
                transferAction === "MATCH" &&
                (
                    typeof existingTransferId !== "string" ||
                    !existingTransferId.trim()
                )
            ) {
                throw new ImportConfirmationError(
                    `Row ${rowNumber}: Select an existing transfer.`,
                );
            }
        }

        reviewedMap.set(rowNumber, {
            rowNumber,
            type,
            category,
            relatedAccountId:
                typeof relatedAccountId === "string"
                    ? relatedAccountId
                    : "",
            transferAction:
                typeof transferAction === "string"
                    ? transferAction
                    : "",
            existingTransferId:
                typeof existingTransferId === "string"
                    ? existingTransferId
                    : "",
        });
    }

    return reviewedMap;
}

export async function POST(request: Request) {
    try {
        // 1. Authentication

        const session = await auth();
        const userId = session?.user?.id;

        if (!userId) {
            return errorResponse("You must sign in first.", 401);
        }

        const contentLength = request.headers.get("content-length");

        if (
            contentLength &&
            Number(contentLength) > MAX_REQUEST_SIZE
        ) {
            return errorResponse("Import request is too large.", 413);
        }

        // 2. Validate submitted form

        let formData: FormData;

        try {
            formData = await request.formData();
        } catch {
            return errorResponse("Invalid import request.", 400);
        }

        const accountId = formData.get("accountId");
        const statementFile = formData.get("statementFile");
        const fileHash = formData.get("fileHash");
        const currency = formData.get("currency");
        const reviewedInput = formData.get("reviewedTransactions");
        const reviewConfirmed = formData.get("reviewConfirmed");

        if (typeof accountId !== "string" || !accountId.trim()) {
            return errorResponse("Select a financial account.", 400);
        }

        if (reviewConfirmed !== "true") {
            return errorResponse("Review the transactions first.", 400);
        }

        if (
            typeof fileHash !== "string" ||
            !/^[a-f0-9]{64}$/.test(fileHash)
        ) {
            return errorResponse("Invalid statement hash.", 400);
        }

        if (
            typeof currency !== "string" ||
            !/^[A-Z]{3}$/.test(currency)
        ) {
            return errorResponse("Invalid account currency.", 400);
        }

        if (
            typeof reviewedInput !== "string" ||
            !reviewedInput.trim()
        ) {
            return errorResponse("Review data is required.", 400);
        }

        if (
            Buffer.byteLength(reviewedInput, "utf-8") >
            MAX_REVIEW_SIZE
        ) {
            return errorResponse("Review data is too large.", 413);
        }

        if (
            !(statementFile instanceof File) ||
            !statementFile.name.toLowerCase().endsWith(".csv")
        ) {
            return errorResponse("A CSV statement is required.", 400);
        }

        if (statementFile.size === 0) {
            return errorResponse("The statement is empty.", 400);
        }

        if (statementFile.size > MAX_FILE_SIZE) {
            return errorResponse("Maximum file size is 5 MB.", 413);
        }

        // 3. Reparse the original statement

        const parsedStatement = parseBankStatement(
            Buffer.from(await statementFile.arrayBuffer()),
        );

        if (parsedStatement.fileHash !== fileHash) {
            return errorResponse(
                "The statement has changed. Review it again.",
                409,
            );
        }

        let reviewedData: unknown;

        try {
            reviewedData = JSON.parse(reviewedInput);
        } catch {
            return errorResponse("Invalid review data.", 400);
        }

        const reviewedMap = validateReviewedTransactions(
            reviewedData,
            parsedStatement.rowCount,
        );

        // 4. Save everything atomically

        const result = await prisma.$transaction(
            async (tx) => {
                const accounts = await tx.account.findMany({
                    where: { userId },
                    select: {
                        id: true,
                        name: true,
                        currency: true,
                        balance: true,
                    },
                });

                const accountMap = new Map(
                    accounts.map((account) => [account.id, account]),
                );

                const account = accountMap.get(accountId);

                if (!account) {
                    throw new ImportConfirmationError(
                        "The selected account was not found.",
                        404,
                    );
                }

                if (account.currency !== currency) {
                    throw new ImportConfirmationError(
                        "The account currency has changed.",
                        409,
                    );
                }

                const existingImport =
                    await tx.statementImport.findUnique({
                        where: {
                            userId_fileHash: {
                                userId,
                                fileHash,
                            },
                        },
                    });

                if (existingImport) {
                    throw new ImportConfirmationError(
                        "This bank statement has already been imported.",
                        409,
                    );
                }

                const statementImport =
                    await tx.statementImport.create({
                        data: {
                            userId,
                            accountId,
                            fileHash,
                            originalFilename: statementFile.name,
                            rowCount: parsedStatement.rowCount,
                        },
                    });

                const balanceChanges = new Map<string, Prisma.Decimal>();

                function adjustBalance(
                    id: string,
                    amount: Prisma.Decimal,
                ) {
                    const previous =
                        balanceChanges.get(id) ?? new Prisma.Decimal(0);

                    balanceChanges.set(id, previous.plus(amount));
                }

                let totalIncome = new Prisma.Decimal(0);
                let totalExpenses = new Prisma.Decimal(0);
                let totalRefunds = new Prisma.Decimal(0);

                let createdCount = 0;
                let matchedTransferCount = 0;

                for (const row of parsedStatement.transactions) {
                    const reviewed = reviewedMap.get(row.rowNumber);

                    if (!reviewed) {
                        throw new ImportConfirmationError(
                            `Row ${row.rowNumber}: Missing review data.`,
                        );
                    }

                    const amount = new Prisma.Decimal(row.amount);
                    const date = new Date(`${row.date}T12:00:00.000Z`);

                    // Internal transfers

                    if (reviewed.type === TransactionType.TRANSFER) {
                        const relatedAccount = accountMap.get(
                            reviewed.relatedAccountId,
                        );

                        if (!relatedAccount) {
                            throw new ImportConfirmationError(
                                `Row ${row.rowNumber}: Related account not found.`,
                            );
                        }

                        const resolved = resolveTransferAccounts(
                            account,
                            relatedAccount,
                            row.direction,
                        );

                        const candidates =
                            await findPotentialTransferMatches(tx, {
                                userId,
                                fromAccountId: resolved.fromAccountId,
                                toAccountId: resolved.toAccountId,
                                amount: row.amount,
                                date: row.date,
                            });

                        let transactionId: string;

                        if (reviewed.transferAction === "MATCH") {
                            const matched = candidates.find(
                                (candidate) =>
                                    candidate.id ===
                                    reviewed.existingTransferId,
                            );

                            if (!matched) {
                                throw new ImportConfirmationError(
                                    `Row ${row.rowNumber}: Existing transfer could not be verified.`,
                                    409,
                                );
                            }

                            const existingLink =
                                await tx.statementTransferLink.findUnique({
                                    where: {
                                        transactionId_direction: {
                                            transactionId: matched.id,
                                            direction: row.direction,
                                        },
                                    },
                                });

                            if (existingLink) {
                                throw new ImportConfirmationError(
                                    `Row ${row.rowNumber}: This side of the transfer has already been imported.`,
                                    409,
                                );
                            }

                            transactionId = matched.id;
                            matchedTransferCount++;

                            // No balance changes for existing transfers.
                        } else {
                            const transfer = await tx.transaction.create({
                                data: {
                                    userId,
                                    accountId: resolved.fromAccountId,
                                    toAccountId: resolved.toAccountId,
                                    title: row.description,
                                    amount,
                                    date,
                                    type: TransactionType.TRANSFER,
                                    category: "Transfer",
                                    statementImportId: statementImport.id,
                                    sourceRowNumber: row.rowNumber,
                                },
                            });

                            transactionId = transfer.id;

                            adjustBalance(
                                resolved.fromAccountId,
                                amount.negated(),
                            );

                            adjustBalance(
                                resolved.toAccountId,
                                amount,
                            );

                            createdCount++;
                        }

                        await tx.statementTransferLink.create({
                            data: {
                                statementImportId: statementImport.id,
                                transactionId,
                                sourceRowNumber: row.rowNumber,
                                direction: row.direction,
                            },
                        });

                        continue;
                    }

                    // Ordinary income, expenses and refunds

                    const validType =
                        row.direction === "CREDIT"
                            ? reviewed.type === TransactionType.INCOME ||
                            reviewed.type === TransactionType.REFUND
                            : reviewed.type === TransactionType.EXPENSE;

                    if (!validType) {
                        throw new ImportConfirmationError(
                            `Row ${row.rowNumber}: Invalid transaction direction.`,
                        );
                    }

                    switch (reviewed.type) {
                        case TransactionType.INCOME:
                            totalIncome = totalIncome.plus(amount);
                            adjustBalance(accountId, amount);
                            break;

                        case TransactionType.EXPENSE:
                            totalExpenses = totalExpenses.plus(amount);
                            adjustBalance(accountId, amount.negated());
                            break;

                        case TransactionType.REFUND:
                            totalRefunds = totalRefunds.plus(amount);
                            adjustBalance(accountId, amount);
                            break;
                    }

                    await tx.transaction.create({
                        data: {
                            userId,
                            accountId,
                            title: row.description,
                            amount,
                            type: reviewed.type,
                            category: reviewed.category,
                            date,
                            statementImportId: statementImport.id,
                            sourceRowNumber: row.rowNumber,
                        },
                    });

                    createdCount++;
                }

                // 5. Apply balance changes

                for (const [id, change] of balanceChanges) {
                    const affectedAccount = accountMap.get(id);

                    if (!affectedAccount) {
                        throw new ImportConfirmationError(
                            "An affected account could not be found.",
                        );
                    }

                    const newBalance =
                        affectedAccount.balance.plus(change);

                    if (newBalance.abs().greaterThan(MAX_BALANCE)) {
                        throw new ImportConfirmationError(
                            "The resulting balance exceeds the supported range.",
                        );
                    }

                    await tx.account.update({
                        where: { id, userId },
                        data: {
                            balance: {
                                increment: change,
                            },
                        },
                    });
                }

                const balanceChange =
                    balanceChanges.get(accountId) ??
                    new Prisma.Decimal(0);

                const netExpenses =
                    totalExpenses.minus(totalRefunds);

                const netCashFlow =
                    totalIncome.minus(netExpenses);

                return {
                    statementImport: {
                        id: statementImport.id,
                        originalFilename: statementFile.name,
                        importedCount: parsedStatement.rowCount,
                        createdCount,
                        matchedTransferCount,
                    },

                    account: {
                        id: account.id,
                        name: account.name,
                        currency: account.currency,
                        previousBalance: account.balance.toFixed(2),
                        balance: account.balance
                            .plus(balanceChange)
                            .toFixed(2),
                        balanceChange: balanceChange.toFixed(2),
                    },

                    summary: {
                        totalIncome: totalIncome.toFixed(2),
                        grossExpenses: totalExpenses.toFixed(2),
                        totalRefunds: totalRefunds.toFixed(2),
                        netExpenses: netExpenses.toFixed(2),
                        netCashFlow: netCashFlow.toFixed(2),
                    },

                    affectedAccountIds: [
                        ...balanceChanges.keys(),
                    ],
                };
            },
            {
                isolationLevel:
                Prisma.TransactionIsolationLevel.Serializable,
                maxWait: 5000,
                timeout: 30000,
            },
        );

        // 6. Refresh affected pages

        try {
            for (const path of [
                "/",
                "/dashboard",
                "/accounts",
                "/transactions",
                "/transactions/import",
                "/budgets",
                "/analytics",
                "/reports",
            ]) {
                revalidatePath(path);
            }

            for (const id of result.affectedAccountIds) {
                revalidatePath(`/accounts/${id}`);
            }
        } catch {
            console.error("Import completed, but cache refresh failed.");
        }

        return NextResponse.json(
            {
                success: true,
                message: "Bank statement imported successfully.",
                statementImport: result.statementImport,
                account: result.account,
                summary: result.summary,
            },
            {
                status: 201,
                headers: {
                    "Cache-Control": "private, no-store",
                },
            },
        );
    } catch (error) {
        if (error instanceof ImportConfirmationError) {
            return errorResponse(error.message, error.status);
        }

        if (
            error instanceof BankStatementParseError ||
            error instanceof TransferResolutionError
        ) {
            return errorResponse(error.message, 400);
        }

        if (
            error instanceof Prisma.PrismaClientKnownRequestError
        ) {
            if (error.code === "P2002") {
                return errorResponse(
                    "This statement or transfer has already been imported.",
                    409,
                );
            }

            if (error.code === "P2034") {
                return errorResponse(
                    "A concurrent update occurred. Please try again.",
                    409,
                );
            }

            if (error.code === "P2020") {
                return errorResponse(
                    "A financial amount exceeds the supported range.",
                    400,
                );
            }
        }

        console.error("Bank statement confirmation failed:", error);

        return errorResponse(
            "An unexpected error occurred while importing the statement.",
            500,
        );
    }
}