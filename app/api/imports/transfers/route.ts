import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

import {
    resolveTransferAccounts,
    buildTransferMatchFilter,
    TransferResolutionError,
} from "@/lib/imports/resolve-transfer";

const headers = {
    "Cache-Control": "private, no-store",
};

function errorResponse(message: string, status: number) {
    return NextResponse.json(
        {
            success: false,
            error: message,
        },
        {
            status,
            headers,
        },
    );
}

export async function POST(request: Request) {
    try {
        // Authenticate the current user.

        const session = await auth();
        const userId = session?.user?.id;

        if (!userId) {
            return errorResponse(
                "You must sign in before checking transfers.",
                401,
            );
        }

        // Read and validate the request.

        let body;

        try {
            body = await request.json();
        } catch {
            return errorResponse("Invalid request body.", 400);
        }

        if (!body || typeof body !== "object") {
            return errorResponse("Invalid transfer request.", 400);
        }

        const {
            accountId,
            relatedAccountId,
            direction,
            amount,
            date,
        } = body;

        if (
            typeof accountId !== "string" ||
            typeof relatedAccountId !== "string" ||
            typeof amount !== "string" ||
            typeof date !== "string" ||
            !accountId.trim() ||
            !relatedAccountId.trim() ||
            (direction !== "CREDIT" && direction !== "DEBIT")
        ) {
            return errorResponse(
                "Invalid transfer details.",
                400,
            );
        }

        if (accountId === relatedAccountId) {
            return errorResponse(
                "Transfer accounts must be different.",
                400,
            );
        }

        // Verify ownership of both accounts.

        const accounts = await prisma.account.findMany({
            where: {
                userId,
                id: {
                    in: [accountId, relatedAccountId],
                },
            },
            select: {
                id: true,
                name: true,
                currency: true,
            },
        });

        const account = accounts.find(
            (item) => item.id === accountId,
        );

        const relatedAccount = accounts.find(
            (item) => item.id === relatedAccountId,
        );

        if (!account || !relatedAccount) {
            return errorResponse(
                "One or both transfer accounts were not found.",
                404,
            );
        }

        // Resolve source and destination accounts.

        const resolved = resolveTransferAccounts(
            account,
            relatedAccount,
            direction,
        );

        // Build the existing transfer search.

        const where = buildTransferMatchFilter({
            userId,
            fromAccountId: resolved.fromAccountId,
            toAccountId: resolved.toAccountId,
            amount,
            date,
        });

        // Find potential matching transactions.

        const matches = await prisma.transaction.findMany({
            where,
            select: {
                id: true,
                title: true,
                amount: true,
                date: true,
            },
            orderBy: [
                { date: "asc" },
                { id: "asc" },
            ],
        });

        // No matching transfers is a valid result.

        if (matches.length === 0) {
            return NextResponse.json(
                {
                    success: true,
                    matches: [],
                },
                {
                    status: 200,
                    headers,
                },
            );
        }

        // Check which transfers have already been imported
        // in the same statement direction.

        const existingLinks =
            await prisma.statementTransferLink.findMany({
                where: {
                    transactionId: {
                        in: matches.map((match) => match.id),
                    },
                    direction,
                },
                select: {
                    transactionId: true,
                },
            });

        const alreadyImportedIds = new Set(
            existingLinks.map((link) => link.transactionId),
        );

        // Return potential matches to the review interface.

        return NextResponse.json(
            {
                success: true,

                matches: matches.map((match) => ({
                    id: match.id,
                    title: match.title,
                    amount: match.amount.toFixed(2),
                    date: match.date
                        .toISOString()
                        .slice(0, 10),

                    alreadyImported:
                        alreadyImportedIds.has(match.id),
                })),
            },
            {
                status: 200,
                headers,
            },
        );

    } catch (error) {
        // Display the actual error in the development terminal.

        console.error("[TRANSFER LOOKUP FAILED]", error);

        if (error instanceof TransferResolutionError) {
            return errorResponse(error.message, 400);
        }

        if (
            error instanceof
            Prisma.PrismaClientKnownRequestError
        ) {
            if (
                error.code === "P2021" ||
                error.code === "P2022"
            ) {
                return errorResponse(
                    "The database schema is out of sync. Apply the Prisma migrations and restart the application.",
                    500,
                );
            }

            return errorResponse(
                `Database error during transfer lookup (${error.code}).`,
                500,
            );
        }

        if (
            error instanceof
            Prisma.PrismaClientValidationError
        ) {
            return errorResponse(
                "Prisma validation failed. Regenerate the Prisma client and restart the application.",
                500,
            );
        }

        return errorResponse(
            "Unable to find existing transfers. Check the server terminal for details.",
            500,
        );
    }
}