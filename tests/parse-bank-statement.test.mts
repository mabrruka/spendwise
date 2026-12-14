import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { Prisma } from "@prisma/client";

import {
    parseBankStatement,
    BankStatementParseError,
} from "../lib/imports/parse-bank-statement.ts";

const fixture = readFileSync(
    new URL(
        "./fixtures/bank-statement.csv",
        import.meta.url,
    ),
);

function createCsv(content: string): Buffer {
    return Buffer.from(content, "utf-8");
}

// TEST 1: Transaction count

test("Extracts all six transactions", () => {
    const result = parseBankStatement(fixture);

    assert.equal(result.rowCount, 6);
    assert.equal(result.transactions.length, 6);
});

// TEST 2: Extraction accuracy

test("Extracts transaction fields accurately", () => {
    const result = parseBankStatement(fixture);

    const expected = [
        {
            rowNumber: 2,
            date: "2026-12-01",
            description: "Monthly Salary",
            amount: "2500.00",
            direction: "CREDIT",
        },
        {
            rowNumber: 3,
            date: "2026-12-02",
            description: "Supermarket",
            amount: "85.50",
            direction: "DEBIT",
        },
        {
            rowNumber: 4,
            date: "2026-12-03",
            description: "Netflix",
            amount: "15.99",
            direction: "DEBIT",
        },
        {
            rowNumber: 5,
            date: "2026-12-04",
            description: "Amazon Refund",
            amount: "45.00",
            direction: "CREDIT",
        },
        {
            rowNumber: 6,
            date: "2026-12-05",
            description: "Restaurant",
            amount: "32.50",
            direction: "DEBIT",
        },
        {
            rowNumber: 7,
            date: "2026-12-06",
            description: "Internal Transfer",
            amount: "200.00",
            direction: "DEBIT",
        },
    ];

    assert.deepEqual(
        result.transactions,
        expected,
    );
});

// TEST 3: Financial totals

test("Calculates correct credit and debit totals", () => {
    const result = parseBankStatement(fixture);

    let credits = new Prisma.Decimal(0);
    let debits = new Prisma.Decimal(0);

    for (const transaction of result.transactions) {
        if (transaction.direction === "CREDIT") {
            credits = credits.plus(transaction.amount);
        } else {
            debits = debits.plus(transaction.amount);
        }
    }

    assert.equal(credits.toFixed(2), "2545.00");
    assert.equal(debits.toFixed(2), "333.99");

    assert.equal(
        credits.minus(debits).toFixed(2),
        "2211.01",
    );
});

// TEST 4: Invalid date

test("Rejects invalid transaction dates", () => {
    const csv = createCsv(
        "Date,Description,Amount\n" +
        "2026-02-30,Invalid Date,-50.00",
    );

    assert.throws(
        () => parseBankStatement(csv),
        BankStatementParseError,
    );
});

// TEST 5: Incorrect date format

test("Rejects unsupported date formats", () => {
    const csv = createCsv(
        "Date,Description,Amount\n" +
        "01/12/2026,Shopping,-50.00",
    );

    assert.throws(
        () => parseBankStatement(csv),
        BankStatementParseError,
    );
});

// TEST 6: Invalid amount

test("Rejects invalid monetary amounts", () => {
    const csv = createCsv(
        "Date,Description,Amount\n" +
        "2026-12-01,Shopping,abc",
    );

    assert.throws(
        () => parseBankStatement(csv),
        BankStatementParseError,
    );
});

// TEST 7: Excessive decimal places

test("Rejects amounts with more than two decimal places", () => {
    const csv = createCsv(
        "Date,Description,Amount\n" +
        "2026-12-01,Shopping,-12.345",
    );

    assert.throws(
        () => parseBankStatement(csv),
        BankStatementParseError,
    );
});

// TEST 8: Incorrect headers

test("Rejects incorrect CSV headers", () => {
    const csv = createCsv(
        "TransactionDate,Title,Value\n" +
        "2026-12-01,Shopping,-50.00",
    );

    assert.throws(
        () => parseBankStatement(csv),
        BankStatementParseError,
    );
});

// TEST 9: Empty file

test("Rejects an empty file", () => {
    assert.throws(
        () => parseBankStatement(Buffer.alloc(0)),
        BankStatementParseError,
    );
});

// TEST 10: Header-only file

test("Rejects a statement without transactions", () => {
    const csv = createCsv(
        "Date,Description,Amount\n",
    );

    assert.throws(
        () => parseBankStatement(csv),
        BankStatementParseError,
    );
});

// TEST 11: Zero amount

test("Rejects zero-value transactions", () => {
    const csv = createCsv(
        "Date,Description,Amount\n" +
        "2026-12-01,Shopping,0.00",
    );

    assert.throws(
        () => parseBankStatement(csv),
        BankStatementParseError,
    );
});

// TEST 12: Empty description

test("Rejects empty transaction descriptions", () => {
    const csv = createCsv(
        "Date,Description,Amount\n" +
        "2026-12-01,,-50.00",
    );

    assert.throws(
        () => parseBankStatement(csv),
        BankStatementParseError,
    );
});

// TEST 13: Quoted descriptions

test("Handles quoted descriptions containing commas", () => {
    const csv = createCsv(
        "Date,Description,Amount\n" +
        '2026-12-01,"Shopping, Istanbul",-75.50',
    );

    const result = parseBankStatement(csv);

    assert.equal(result.rowCount, 1);

    assert.equal(
        result.transactions[0].description,
        "Shopping, Istanbul",
    );

    assert.equal(
        result.transactions[0].amount,
        "75.50",
    );
});

// TEST 14: Malformed CSV

test("Rejects malformed CSV records", () => {
    const csv = createCsv(
        "Date,Description,Amount\n" +
        "2026-12-01,Shopping,-50.00,Extra",
    );

    assert.throws(
        () => parseBankStatement(csv),
        BankStatementParseError,
    );
});

// TEST 15: Identical file hashes

test("Generates identical hashes for identical files", () => {
    const first = parseBankStatement(fixture);
    const second = parseBankStatement(
        Buffer.from(fixture),
    );

    assert.equal(first.fileHash, second.fileHash);

    assert.match(
        first.fileHash,
        /^[a-f0-9]{64}$/,
    );
});

// TEST 16: Modified file hashes

test("Generates different hashes for modified files", () => {
    const modified = createCsv(
        fixture
            .toString("utf-8")
            .replace("2500.00", "2600.00"),
    );

    const first = parseBankStatement(fixture);
    const second = parseBankStatement(modified);

    assert.notEqual(
        first.fileHash,
        second.fileHash,
    );
});

// TEST 17: File size limit

test("Rejects files larger than 5 MB", () => {
    const oversized = Buffer.alloc(
        5 * 1024 * 1024 + 1,
        "a",
    );

    assert.throws(
        () => parseBankStatement(oversized),
        BankStatementParseError,
    );
});

// TEST 18: Transaction count limit

test("Rejects statements with more than 5000 transactions", () => {
    const rows = Array.from(
        { length: 5001 },
        () => "2026-12-01,Shopping,-10.00",
    );

    const csv = createCsv(
        "Date,Description,Amount\n" +
        rows.join("\n"),
    );

    assert.throws(
        () => parseBankStatement(csv),
        BankStatementParseError,
    );
});

// TEST 19: UTF-8 BOM support

test("Handles CSV files with a UTF-8 BOM", () => {
    const csv = createCsv(
        "\uFEFFDate,Description,Amount\n" +
        "2026-12-01,Shopping,-50.00",
    );

    const result = parseBankStatement(csv);

    assert.equal(result.rowCount, 1);
    assert.equal(
        result.transactions[0].amount,
        "50.00",
    );
});

// TEST 20: Invalid UTF-8 encoding

test("Rejects invalid UTF-8 encoding", () => {
    const invalid = Buffer.from([
        0xff,
        0xfe,
        0xff,
    ]);

    assert.throws(
        () => parseBankStatement(invalid),
        BankStatementParseError,
    );
});