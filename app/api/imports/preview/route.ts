import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";

import {
    parseBankStatement,
    BankStatementParseError,
} from "@/lib/imports/parse-bank-statement";

import {
    categorizeBankTransactions,
} from "@/lib/imports/categorize-transaction";

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_REQUEST_SIZE = MAX_FILE_SIZE + 64 * 1024;

function errorResponse(
    message: string,
    status: number,
) {
    return NextResponse.json(
        {
            success: false,
            error: message,
        },
        {
            status,
            headers: {
                "Cache-Control": "private, no-store",
            },
        },
    );
}

export async function POST(request: Request) {
    try {
        // 1. Authenticate the user.

        const session = await auth();
        const userId = session?.user?.id;

        if (!userId) {
            return errorResponse(
                "You must sign in before importing a statement.",
                401,
            );
        }

        // 2. Validate the request size.

        const contentLength =
            request.headers.get("content-length");

        if (
            contentLength &&
            Number(contentLength) > MAX_REQUEST_SIZE
        ) {
            return errorResponse(
                "The upload exceeds the maximum allowed size.",
                413,
            );
        }

        // 3. Read the submitted form data.

        let formData: FormData;

        try {
            formData = await request.formData();
        } catch {
            return errorResponse(
                "Invalid upload request.",
                400,
            );
        }

        const accountId = formData.get("accountId");
        const statementFile = formData.get("statementFile");

        // 4. Validate the selected account.

        if (
            typeof accountId !== "string" ||
            !accountId.trim()
        ) {
            return errorResponse(
                "Please select a financial account.",
                400,
            );
        }

        const account = await prisma.account.findFirst({
            where: {
                id: accountId,
                userId,
            },
            select: {
                id: true,
                name: true,
                currency: true,
            },
        });

        if (!account) {
            return errorResponse(
                "The selected financial account was not found.",
                404,
            );
        }

        // 5. Validate the uploaded file.

        if (!(statementFile instanceof File)) {
            return errorResponse(
                "Please upload a CSV bank statement.",
                400,
            );
        }

        if (
            !statementFile.name
                .toLowerCase()
                .endsWith(".csv")
        ) {
            return errorResponse(
                "Only CSV bank statements are currently supported.",
                400,
            );
        }

        if (statementFile.size === 0) {
            return errorResponse(
                "The uploaded CSV file is empty.",
                400,
            );
        }

        if (statementFile.size > MAX_FILE_SIZE) {
            return errorResponse(
                "The CSV file exceeds the maximum size of 5 MB.",
                413,
            );
        }

        // 6. Convert the uploaded file into a buffer.

        const fileBuffer = Buffer.from(
            await statementFile.arrayBuffer(),
        );

        // 7. Extract transactions using the existing parser.

        const parsedStatement =
            parseBankStatement(fileBuffer);

        // 8. Check whether the same statement was
        // previously imported by this user.

        const existingImport =
            await prisma.statementImport.findUnique({
                where: {
                    userId_fileHash: {
                        userId,
                        fileHash: parsedStatement.fileHash,
                    },
                },
                select: {
                    id: true,
                    createdAt: true,
                },
            });

        if (existingImport) {
            return errorResponse(
                "This bank statement has already been imported.",
                409,
            );
        }

        // 9. Automatically categorize extracted transactions.

        const categorizedTransactions =
            categorizeBankTransactions(
                parsedStatement.transactions,
            );

        // 10. Calculate raw statement totals.

        let totalCredits = new Prisma.Decimal(0);
        let totalDebits = new Prisma.Decimal(0);

        for (
            const transaction of categorizedTransactions
            ) {
            const amount = new Prisma.Decimal(
                transaction.amount,
            );

            if (transaction.direction === "CREDIT") {
                totalCredits = totalCredits.plus(amount);
            } else {
                totalDebits = totalDebits.plus(amount);
            }
        }

        const netMovement =
            totalCredits.minus(totalDebits);

        // 11. Calculate categorization statistics.

        const categorizationSummary = {
            incomeCount: 0,
            expenseCount: 0,
            refundCount: 0,
            transferCount: 0,
            highConfidenceCount: 0,
            mediumConfidenceCount: 0,
            lowConfidenceCount: 0,
            requiresAttentionCount: 0,
        };

        for (
            const transaction of categorizedTransactions
            ) {
            switch (transaction.suggestedType) {
                case "INCOME":
                    categorizationSummary.incomeCount++;
                    break;

                case "EXPENSE":
                    categorizationSummary.expenseCount++;
                    break;

                case "REFUND":
                    categorizationSummary.refundCount++;
                    break;

                case "TRANSFER":
                    categorizationSummary.transferCount++;
                    break;
            }

            switch (transaction.confidence) {
                case "HIGH":
                    categorizationSummary.highConfidenceCount++;
                    break;

                case "MEDIUM":
                    categorizationSummary.mediumConfidenceCount++;
                    break;

                case "LOW":
                    categorizationSummary.lowConfidenceCount++;
                    break;
            }

            // Prioritize uncertain transactions,
            // refunds and transfers during review.

            if (
                transaction.confidence === "LOW" ||
                transaction.suggestedType === "TRANSFER" ||
                transaction.suggestedType === "REFUND"
            ) {
                categorizationSummary.requiresAttentionCount++;
            }
        }

        // 12. Return categorized transactions for review.
        // Nothing is saved to the database at this stage.

        return NextResponse.json(
            {
                success: true,

                account: {
                    id: account.id,
                    name: account.name,
                    currency: account.currency,
                },

                statement: {
                    originalFilename: statementFile.name,
                    fileHash: parsedStatement.fileHash,
                    fileSize: statementFile.size,
                    rowCount: parsedStatement.rowCount,
                },

                summary: {
                    totalCredits: totalCredits.toFixed(2),
                    totalDebits: totalDebits.toFixed(2),
                    netMovement: netMovement.toFixed(2),
                },

                categorizationSummary,

                transactions: categorizedTransactions,
            },
            {
                status: 200,
                headers: {
                    "Cache-Control": "private, no-store",
                },
            },
        );
    } catch (error) {
        if (error instanceof BankStatementParseError) {
            return errorResponse(
                error.message,
                400,
            );
        }

        console.error(
            "Bank statement preview failed.",
        );

        return errorResponse(
            "An unexpected error occurred while processing the statement.",
            500,
        );
    }
}