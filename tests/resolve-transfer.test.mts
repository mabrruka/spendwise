import assert from "node:assert/strict";
import { test } from "node:test";
import { TransactionType } from "@prisma/client";

import {
    resolveTransferAccounts,
    validateTransferAmount,
    validateTransferDate,
    buildTransferMatchFilter,
    TransferResolutionError,
} from "../lib/imports/resolve-transfer.ts";

import type {
    TransferAccount,
    TransferDirection,
    TransferMatchInput,
} from "../lib/imports/resolve-transfer.ts";

// ==========================================
// TEST DATA
// ==========================================

const checkingAccount: TransferAccount = {
    id: "checking-account",
    name: "Checking",
    currency: "USD",
};

const savingsAccount: TransferAccount = {
    id: "savings-account",
    name: "Savings",
    currency: "USD",
};

const euroAccount: TransferAccount = {
    id: "euro-account",
    name: "Euro Account",
    currency: "EUR",
};

const matchInput: TransferMatchInput = {
    userId: "test-user",
    fromAccountId: checkingAccount.id,
    toAccountId: savingsAccount.id,
    amount: "200.00",
    date: "2026-12-06",
};

// ==========================================
// 1. TRANSFER ACCOUNT RESOLUTION
// ==========================================

test("Resolves outgoing internal transfers", () => {
    const result = resolveTransferAccounts(
        checkingAccount,
        savingsAccount,
        "DEBIT",
    );

    assert.deepEqual(result, {
        fromAccountId: checkingAccount.id,
        toAccountId: savingsAccount.id,
        fromAccountName: "Checking",
        toAccountName: "Savings",
        currency: "USD",
    });
});

test("Resolves incoming internal transfers", () => {
    const result = resolveTransferAccounts(
        checkingAccount,
        savingsAccount,
        "CREDIT",
    );

    assert.deepEqual(result, {
        fromAccountId: savingsAccount.id,
        toAccountId: checkingAccount.id,
        fromAccountName: "Savings",
        toAccountName: "Checking",
        currency: "USD",
    });
});

test("Rejects transfers between the same account", () => {
    assert.throws(
        () =>
            resolveTransferAccounts(
                checkingAccount,
                checkingAccount,
                "DEBIT",
            ),
        TransferResolutionError,
    );
});

test("Rejects transfers between different currencies", () => {
    assert.throws(
        () =>
            resolveTransferAccounts(
                checkingAccount,
                euroAccount,
                "DEBIT",
            ),
        TransferResolutionError,
    );
});

test("Rejects a missing statement account ID", () => {
    assert.throws(
        () =>
            resolveTransferAccounts(
                {
                    ...checkingAccount,
                    id: "",
                },
                savingsAccount,
                "DEBIT",
            ),
        TransferResolutionError,
    );
});

test("Rejects a missing related account ID", () => {
    assert.throws(
        () =>
            resolveTransferAccounts(
                checkingAccount,
                {
                    ...savingsAccount,
                    id: "",
                },
                "DEBIT",
            ),
        TransferResolutionError,
    );
});

test("Rejects an invalid transfer direction", () => {
    assert.throws(
        () =>
            resolveTransferAccounts(
                checkingAccount,
                savingsAccount,
                "INVALID" as TransferDirection,
            ),
        TransferResolutionError,
    );
});

test("Does not modify original account objects", () => {
    const originalChecking = {
        ...checkingAccount,
    };

    const originalSavings = {
        ...savingsAccount,
    };

    resolveTransferAccounts(
        checkingAccount,
        savingsAccount,
        "CREDIT",
    );

    assert.deepEqual(
        checkingAccount,
        originalChecking,
    );

    assert.deepEqual(
        savingsAccount,
        originalSavings,
    );
});

// ==========================================
// 2. TRANSFER AMOUNT VALIDATION
// ==========================================

test("Accepts a valid transfer amount", () => {
    const amount = validateTransferAmount(
        "200.00",
    );

    assert.equal(
        amount.toFixed(2),
        "200.00",
    );
});

test("Accepts a whole-number transfer amount", () => {
    const amount = validateTransferAmount(
        "200",
    );

    assert.equal(
        amount.toFixed(2),
        "200.00",
    );
});

test("Accepts the minimum positive transfer amount", () => {
    const amount = validateTransferAmount(
        "0.01",
    );

    assert.equal(
        amount.toFixed(2),
        "0.01",
    );
});

test("Accepts the maximum supported transfer amount", () => {
    const amount = validateTransferAmount(
        "999999999999.99",
    );

    assert.equal(
        amount.toFixed(2),
        "999999999999.99",
    );
});

test("Rejects zero transfer amounts", () => {
    assert.throws(
        () => validateTransferAmount("0.00"),
        TransferResolutionError,
    );
});

test("Rejects negative transfer amounts", () => {
    assert.throws(
        () => validateTransferAmount("-200.00"),
        TransferResolutionError,
    );
});

test("Rejects nonnumeric transfer amounts", () => {
    assert.throws(
        () => validateTransferAmount("abc"),
        TransferResolutionError,
    );
});

test("Rejects excessive decimal places", () => {
    assert.throws(
        () => validateTransferAmount("200.123"),
        TransferResolutionError,
    );
});

test("Rejects amounts above the database limit", () => {
    assert.throws(
        () =>
            validateTransferAmount(
                "1000000000000.00",
            ),
        TransferResolutionError,
    );
});

test("Rejects empty transfer amounts", () => {
    assert.throws(
        () => validateTransferAmount(""),
        TransferResolutionError,
    );
});

test("Rejects scientific notation", () => {
    assert.throws(
        () => validateTransferAmount("2e2"),
        TransferResolutionError,
    );
});

// ==========================================
// 3. TRANSFER DATE VALIDATION
// ==========================================

test("Accepts a valid transfer date", () => {
    const date = validateTransferDate(
        "2026-12-06",
    );

    assert.equal(
        date.toISOString(),
        "2026-12-06T12:00:00.000Z",
    );
});

test("Accepts a valid leap-year date", () => {
    const date = validateTransferDate(
        "2024-02-29",
    );

    assert.equal(
        date.toISOString(),
        "2024-02-29T12:00:00.000Z",
    );
});

test("Rejects an invalid leap-year date", () => {
    assert.throws(
        () =>
            validateTransferDate(
                "2026-02-29",
            ),
        TransferResolutionError,
    );
});

test("Rejects an invalid calendar date", () => {
    assert.throws(
        () =>
            validateTransferDate(
                "2026-04-31",
            ),
        TransferResolutionError,
    );
});

test("Rejects unsupported transfer date formats", () => {
    assert.throws(
        () =>
            validateTransferDate(
                "06/12/2026",
            ),
        TransferResolutionError,
    );
});

test("Rejects an empty transfer date", () => {
    assert.throws(
        () => validateTransferDate(""),
        TransferResolutionError,
    );
});

// ==========================================
// 4. POTENTIAL DUPLICATE MATCHING
// ==========================================

test("Builds a user-scoped transfer match filter", () => {
    const filter =
        buildTransferMatchFilter(matchInput);

    assert.equal(
        filter.userId,
        "test-user",
    );

    assert.equal(
        filter.type,
        TransactionType.TRANSFER,
    );

    assert.equal(
        filter.accountId,
        checkingAccount.id,
    );

    assert.equal(
        filter.toAccountId,
        savingsAccount.id,
    );
});

test("Matches the exact transfer amount", () => {
    const filter =
        buildTransferMatchFilter(matchInput);

    assert.equal(
        filter.amount?.toString(),
        "200",
    );
});

test("Searches one calendar day on either side", () => {
    const filter =
        buildTransferMatchFilter(matchInput);

    assert.deepEqual(filter.date, {
        gte: new Date(
            "2026-12-05T00:00:00.000Z",
        ),
        lt: new Date(
            "2026-12-08T00:00:00.000Z",
        ),
    });
});

test("Handles duplicate matching across month boundaries", () => {
    const filter = buildTransferMatchFilter({
        ...matchInput,
        date: "2026-12-01",
    });

    assert.deepEqual(filter.date, {
        gte: new Date(
            "2026-11-30T00:00:00.000Z",
        ),
        lt: new Date(
            "2026-12-03T00:00:00.000Z",
        ),
    });
});

test("Handles duplicate matching across year boundaries", () => {
    const filter = buildTransferMatchFilter({
        ...matchInput,
        date: "2026-12-31",
    });

    assert.deepEqual(filter.date, {
        gte: new Date(
            "2026-12-30T00:00:00.000Z",
        ),
        lt: new Date(
            "2027-01-02T00:00:00.000Z",
        ),
    });
});

test("Rejects duplicate matching without a user ID", () => {
    assert.throws(
        () =>
            buildTransferMatchFilter({
                ...matchInput,
                userId: "",
            }),
        TransferResolutionError,
    );
});

test("Rejects duplicate matching without a source account", () => {
    assert.throws(
        () =>
            buildTransferMatchFilter({
                ...matchInput,
                fromAccountId: "",
            }),
        TransferResolutionError,
    );
});

test("Rejects duplicate matching without a destination account", () => {
    assert.throws(
        () =>
            buildTransferMatchFilter({
                ...matchInput,
                toAccountId: "",
            }),
        TransferResolutionError,
    );
});

test("Rejects duplicate matching for the same account", () => {
    assert.throws(
        () =>
            buildTransferMatchFilter({
                ...matchInput,
                toAccountId:
                checkingAccount.id,
            }),
        TransferResolutionError,
    );
});

test("Rejects invalid amounts during duplicate matching", () => {
    assert.throws(
        () =>
            buildTransferMatchFilter({
                ...matchInput,
                amount: "-200.00",
            }),
        TransferResolutionError,
    );
});

test("Rejects invalid dates during duplicate matching", () => {
    assert.throws(
        () =>
            buildTransferMatchFilter({
                ...matchInput,
                date: "2026-13-01",
            }),
        TransferResolutionError,
    );
});

// ==========================================
// 5. INTEGRATION BETWEEN RESOLUTION
//    AND DUPLICATE MATCHING
// ==========================================

test("Both sides of the same transfer produce identical match filters", () => {
    const outgoing = resolveTransferAccounts(
        checkingAccount,
        savingsAccount,
        "DEBIT",
    );

    const incoming = resolveTransferAccounts(
        savingsAccount,
        checkingAccount,
        "CREDIT",
    );

    const outgoingFilter =
        buildTransferMatchFilter({
            userId: "test-user",
            fromAccountId:
            outgoing.fromAccountId,
            toAccountId:
            outgoing.toAccountId,
            amount: "200.00",
            date: "2026-12-06",
        });

    const incomingFilter =
        buildTransferMatchFilter({
            userId: "test-user",
            fromAccountId:
            incoming.fromAccountId,
            toAccountId:
            incoming.toAccountId,
            amount: "200.00",
            date: "2026-12-06",
        });

    assert.deepEqual(
        outgoingFilter,
        incomingFilter,
    );
});

test("Opposite transfer directions produce different match filters", () => {
    const outgoing = resolveTransferAccounts(
        checkingAccount,
        savingsAccount,
        "DEBIT",
    );

    const incoming = resolveTransferAccounts(
        checkingAccount,
        savingsAccount,
        "CREDIT",
    );

    const outgoingFilter =
        buildTransferMatchFilter({
            ...matchInput,
            fromAccountId:
            outgoing.fromAccountId,
            toAccountId:
            outgoing.toAccountId,
        });

    const incomingFilter =
        buildTransferMatchFilter({
            ...matchInput,
            fromAccountId:
            incoming.fromAccountId,
            toAccountId:
            incoming.toAccountId,
        });

    assert.notDeepEqual(
        outgoingFilter,
        incomingFilter,
    );
});