import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

import {
    categorizeTransaction,
    categorizeBankTransactions,
} from "../lib/imports/categorize-transaction.ts";

import {
    parseBankStatement,
} from "../lib/imports/parse-bank-statement.ts";

import type {
    ParsedBankTransaction,
} from "../lib/imports/parse-bank-statement.ts";

function createTransaction(
    description: string,
    direction: "CREDIT" | "DEBIT",
): ParsedBankTransaction {
    return {
        rowNumber: 2,
        date: "2026-12-01",
        description,
        amount: "100.00",
        direction,
    };
}

// ==========================================
// INCOME CATEGORIZATION
// ==========================================

test("Categorizes salary as income", () => {
    const result = categorizeTransaction(
        createTransaction("Monthly Salary", "CREDIT"),
    );

    assert.equal(result.type, "INCOME");
    assert.equal(result.category, "Salary");
    assert.equal(result.confidence, "HIGH");
});

test("Categorizes freelance income", () => {
    const result = categorizeTransaction(
        createTransaction("Upwork Payment", "CREDIT"),
    );

    assert.equal(result.type, "INCOME");
    assert.equal(result.category, "Freelance");
});

test("Categorizes business income", () => {
    const result = categorizeTransaction(
        createTransaction("Invoice Payment", "CREDIT"),
    );

    assert.equal(result.type, "INCOME");
    assert.equal(result.category, "Business");
});

test("Categorizes investment income", () => {
    const result = categorizeTransaction(
        createTransaction("Dividend Payment", "CREDIT"),
    );

    assert.equal(result.type, "INCOME");
    assert.equal(result.category, "Investments");
});

test("Categorizes received gifts", () => {
    const result = categorizeTransaction(
        createTransaction("Birthday Gift", "CREDIT"),
    );

    assert.equal(result.type, "INCOME");
    assert.equal(result.category, "Gifts");
});

// ==========================================
// EXPENSE CATEGORIZATION
// ==========================================

test("Categorizes supermarket purchases as groceries", () => {
    const result = categorizeTransaction(
        createTransaction("Supermarket", "DEBIT"),
    );

    assert.equal(result.type, "EXPENSE");
    assert.equal(result.category, "Groceries");
});

test("Categorizes Amazon purchases as shopping", () => {
    const result = categorizeTransaction(
        createTransaction("Amazon Purchase", "DEBIT"),
    );

    assert.equal(result.type, "EXPENSE");
    assert.equal(result.category, "Shopping");
});

test("Categorizes restaurant expenses", () => {
    const result = categorizeTransaction(
        createTransaction("Restaurant", "DEBIT"),
    );

    assert.equal(result.type, "EXPENSE");
    assert.equal(result.category, "Food & Dining");
});

test("Categorizes transportation expenses", () => {
    const result = categorizeTransaction(
        createTransaction("Uber Ride", "DEBIT"),
    );

    assert.equal(result.type, "EXPENSE");
    assert.equal(result.category, "Transportation");
});

test("Categorizes utility bills", () => {
    const result = categorizeTransaction(
        createTransaction("Electricity Bill", "DEBIT"),
    );

    assert.equal(result.type, "EXPENSE");
    assert.equal(result.category, "Bills & Utilities");
});

test("Categorizes Netflix as entertainment", () => {
    const result = categorizeTransaction(
        createTransaction("Netflix Subscription", "DEBIT"),
    );

    assert.equal(result.type, "EXPENSE");
    assert.equal(result.category, "Entertainment");
});

test("Categorizes pharmacy expenses as healthcare", () => {
    const result = categorizeTransaction(
        createTransaction("Pharmacy Purchase", "DEBIT"),
    );

    assert.equal(result.type, "EXPENSE");
    assert.equal(result.category, "Healthcare");
});

test("Categorizes rent as housing", () => {
    const result = categorizeTransaction(
        createTransaction("Monthly Rent", "DEBIT"),
    );

    assert.equal(result.type, "EXPENSE");
    assert.equal(result.category, "Housing");
});

// ==========================================
// REFUND CATEGORIZATION
// ==========================================

test("Categorizes Amazon refund correctly", () => {
    const result = categorizeTransaction(
        createTransaction("Amazon Refund", "CREDIT"),
    );

    assert.equal(result.type, "REFUND");
    assert.equal(result.category, "Shopping");
    assert.equal(result.confidence, "MEDIUM");
});

test("Categorizes grocery refunds correctly", () => {
    const result = categorizeTransaction(
        createTransaction("Supermarket Refund", "CREDIT"),
    );

    assert.equal(result.type, "REFUND");
    assert.equal(result.category, "Groceries");
});

test("Uses fallback category for unknown refunds", () => {
    const result = categorizeTransaction(
        createTransaction("Purchase Reversal", "CREDIT"),
    );

    assert.equal(result.type, "REFUND");
    assert.equal(result.category, "Other Expense");
});

test("Does not classify outgoing money as a refund", () => {
    const result = categorizeTransaction(
        createTransaction("Amazon Refund", "DEBIT"),
    );

    assert.equal(result.type, "EXPENSE");
    assert.equal(result.category, "Shopping");
});

// ==========================================
// TRANSFER CATEGORIZATION
// ==========================================

test("Identifies outgoing internal transfers", () => {
    const result = categorizeTransaction(
        createTransaction("Internal Transfer", "DEBIT"),
    );

    assert.equal(result.type, "TRANSFER");
    assert.equal(result.category, "Transfer");
    assert.equal(result.confidence, "MEDIUM");
});

test("Identifies incoming internal transfers", () => {
    const result = categorizeTransaction(
        createTransaction(
            "Transfer From Own Account",
            "CREDIT",
        ),
    );

    assert.equal(result.type, "TRANSFER");
    assert.equal(result.category, "Transfer");
});

test("Does not assume every transfer is internal", () => {
    const result = categorizeTransaction(
        createTransaction("Bank Transfer", "DEBIT"),
    );

    assert.equal(result.type, "EXPENSE");
    assert.equal(result.category, "Other Expense");
    assert.equal(result.confidence, "LOW");
});

// ==========================================
// FALLBACK AND NORMALIZATION
// ==========================================

test("Handles unknown incoming transactions", () => {
    const result = categorizeTransaction(
        createTransaction("Unknown Payment", "CREDIT"),
    );

    assert.equal(result.type, "INCOME");
    assert.equal(result.category, "Other Income");
    assert.equal(result.confidence, "LOW");
});

test("Handles unknown outgoing transactions", () => {
    const result = categorizeTransaction(
        createTransaction("Unknown Purchase", "DEBIT"),
    );

    assert.equal(result.type, "EXPENSE");
    assert.equal(result.category, "Other Expense");
    assert.equal(result.confidence, "LOW");
});

test("Handles uppercase descriptions", () => {
    const result = categorizeTransaction(
        createTransaction("NETFLIX SUBSCRIPTION", "DEBIT"),
    );

    assert.equal(result.category, "Entertainment");
});

test("Handles punctuation in descriptions", () => {
    const result = categorizeTransaction(
        createTransaction("AMAZON-REFUND", "CREDIT"),
    );

    assert.equal(result.type, "REFUND");
    assert.equal(result.category, "Shopping");
});

test("Handles Turkish salary descriptions", () => {
    const result = categorizeTransaction(
        createTransaction("MAAŞ ÖDEMESİ", "CREDIT"),
    );

    assert.equal(result.type, "INCOME");
    assert.equal(result.category, "Salary");
});

test("Handles Turkish grocery descriptions", () => {
    const result = categorizeTransaction(
        createTransaction("ŞOK MARKET", "DEBIT"),
    );

    assert.equal(result.category, "Groceries");
});

test("Handles Turkish refund descriptions", () => {
    const result = categorizeTransaction(
        createTransaction("TRENDYOL İADE", "CREDIT"),
    );

    assert.equal(result.type, "REFUND");
    assert.equal(result.category, "Shopping");
});

test("Handles Turkish internal transfer descriptions", () => {
    const result = categorizeTransaction(
        createTransaction("VİRMAN", "DEBIT"),
    );

    assert.equal(result.type, "TRANSFER");
});

test("Avoids matching keywords inside unrelated words", () => {
    const result = categorizeTransaction(
        createTransaction("Current Payment", "DEBIT"),
    );

    assert.equal(result.category, "Other Expense");
    assert.equal(result.confidence, "LOW");
});

// ==========================================
// CSV PARSER INTEGRATION
// ==========================================

test("Correctly categorizes all six sample CSV transactions", () => {
    const fileBuffer = readFileSync(
        new URL(
            "./fixtures/bank-statement.csv",
            import.meta.url,
        ),
    );

    const parsedStatement =
        parseBankStatement(fileBuffer);

    const categorizedTransactions =
        categorizeBankTransactions(
            parsedStatement.transactions,
        );

    assert.equal(categorizedTransactions.length, 6);

    const actualResults =
        categorizedTransactions.map((transaction) => ({
            description: transaction.description,
            type: transaction.suggestedType,
            category: transaction.suggestedCategory,
        }));

    const expectedResults = [
        {
            description: "Monthly Salary",
            type: "INCOME",
            category: "Salary",
        },
        {
            description: "Supermarket",
            type: "EXPENSE",
            category: "Groceries",
        },
        {
            description: "Netflix",
            type: "EXPENSE",
            category: "Entertainment",
        },
        {
            description: "Amazon Refund",
            type: "REFUND",
            category: "Shopping",
        },
        {
            description: "Restaurant",
            type: "EXPENSE",
            category: "Food & Dining",
        },
        {
            description: "Internal Transfer",
            type: "TRANSFER",
            category: "Transfer",
        },
    ];

    assert.deepEqual(actualResults, expectedResults);
});

test("Preserves original extracted transaction fields", () => {
    const original = createTransaction(
        "Amazon Refund",
        "CREDIT",
    );

    const [categorized] =
        categorizeBankTransactions([original]);

    assert.equal(categorized.rowNumber, original.rowNumber);
    assert.equal(categorized.date, original.date);
    assert.equal(categorized.description, original.description);
    assert.equal(categorized.amount, original.amount);
    assert.equal(categorized.direction, original.direction);
});

test("Returns an empty array for no transactions", () => {
    const result = categorizeBankTransactions([]);

    assert.deepEqual(result, []);
});