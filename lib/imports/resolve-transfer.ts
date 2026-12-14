import {
    Prisma,
    TransactionType,
} from "@prisma/client";

export type TransferDirection =
    | "CREDIT"
    | "DEBIT";

export type TransferAccount = {
    id: string;
    name: string;
    currency: string;
};

export type ResolvedTransfer = {
    fromAccountId: string;
    toAccountId: string;
    fromAccountName: string;
    toAccountName: string;
    currency: string;
};

export type TransferMatchInput = {
    userId: string;
    fromAccountId: string;
    toAccountId: string;
    amount: string;
    date: string;
};

export class TransferResolutionError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "TransferResolutionError";
    }
}

// ==========================================
// 1. RESOLVE SOURCE AND DESTINATION ACCOUNTS
// ==========================================

export function resolveTransferAccounts(
    statementAccount: TransferAccount,
    relatedAccount: TransferAccount,
    direction: TransferDirection,
): ResolvedTransfer {
    if (
        !statementAccount.id ||
        !relatedAccount.id
    ) {
        throw new TransferResolutionError(
            "Both transfer accounts are required.",
        );
    }

    if (
        statementAccount.id === relatedAccount.id
    ) {
        throw new TransferResolutionError(
            "Source and destination accounts must be different.",
        );
    }

    if (
        statementAccount.currency !==
        relatedAccount.currency
    ) {
        throw new TransferResolutionError(
            "Transfers between different currencies are not supported.",
        );
    }

    if (
        direction !== "CREDIT" &&
        direction !== "DEBIT"
    ) {
        throw new TransferResolutionError(
            "Invalid transfer direction.",
        );
    }

    const fromAccount =
        direction === "DEBIT"
            ? statementAccount
            : relatedAccount;

    const toAccount =
        direction === "DEBIT"
            ? relatedAccount
            : statementAccount;

    return {
        fromAccountId: fromAccount.id,
        toAccountId: toAccount.id,
        fromAccountName: fromAccount.name,
        toAccountName: toAccount.name,
        currency: statementAccount.currency,
    };
}

// ==========================================
// 2. VALIDATE TRANSFER AMOUNT
// ==========================================

export function validateTransferAmount(
    amountInput: string,
): Prisma.Decimal {
    if (
        !/^\d+(\.\d{1,2})?$/.test(amountInput)
    ) {
        throw new TransferResolutionError(
            "Invalid transfer amount.",
        );
    }

    const amount = new Prisma.Decimal(
        amountInput,
    );

    if (
        amount.lessThanOrEqualTo(0) ||
        amount.greaterThan("999999999999.99")
    ) {
        throw new TransferResolutionError(
            "Transfer amount is outside the supported range.",
        );
    }

    return amount;
}

// ==========================================
// 3. VALIDATE TRANSFER DATE
// ==========================================

export function validateTransferDate(
    dateInput: string,
): Date {
    if (
        !/^\d{4}-\d{2}-\d{2}$/.test(dateInput)
    ) {
        throw new TransferResolutionError(
            "Invalid transfer date format.",
        );
    }

    const date = new Date(
        `${dateInput}T12:00:00.000Z`,
    );

    if (
        Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !==
        dateInput
    ) {
        throw new TransferResolutionError(
            "Invalid transfer date.",
        );
    }

    return date;
}

// ==========================================
// 4. BUILD POTENTIAL DUPLICATE SEARCH
// ==========================================

export function buildTransferMatchFilter(
    input: TransferMatchInput,
): Prisma.TransactionWhereInput {
    if (
        !input.userId ||
        !input.fromAccountId ||
        !input.toAccountId
    ) {
        throw new TransferResolutionError(
            "Transfer matching requires a user and both accounts.",
        );
    }

    if (
        input.fromAccountId ===
        input.toAccountId
    ) {
        throw new TransferResolutionError(
            "Cannot match a transfer to the same account.",
        );
    }

    const amount = validateTransferAmount(
        input.amount,
    );

    const date = validateTransferDate(
        input.date,
    );

    // Search the transaction date and one
    // calendar day on either side.
    //
    // Banks may use different posting dates
    // for the two sides of a transfer.

    const startDate = new Date(date);

    startDate.setUTCHours(0, 0, 0, 0);

    startDate.setUTCDate(
        startDate.getUTCDate() - 1,
    );

    const endDate = new Date(date);

    endDate.setUTCHours(0, 0, 0, 0);

    endDate.setUTCDate(
        endDate.getUTCDate() + 2,
    );

    return {
        userId: input.userId,

        type: TransactionType.TRANSFER,

        accountId: input.fromAccountId,

        toAccountId: input.toAccountId,

        amount,

        date: {
            gte: startDate,
            lt: endDate,
        },
    };
}

// ==========================================
// 5. FIND POTENTIAL EXISTING TRANSFERS
// ==========================================

export async function findPotentialTransferMatches(
    tx: Prisma.TransactionClient,
    input: TransferMatchInput,
) {
    const where = buildTransferMatchFilter(
        input,
    );

    return tx.transaction.findMany({
        where,

        select: {
            id: true,
            title: true,
            amount: true,
            date: true,
            accountId: true,
            toAccountId: true,
            statementImportId: true,
            sourceRowNumber: true,
        },

        orderBy: [
            {
                date: "asc",
            },
            {
                createdAt: "asc",
            },
            {
                id: "asc",
            },
        ],
    });
}