import { parse } from "csv-parse/sync";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_TRANSACTION_ROWS = 5000;
const MAX_DESCRIPTION_LENGTH = 500;

const EXPECTED_HEADERS = [
    "date",
    "description",
    "amount",
];

export type ParsedBankTransaction = {
    rowNumber: number;
    date: string;
    description: string;
    amount: string;
    direction: "CREDIT" | "DEBIT";
};

export type ParsedBankStatement = {
    fileHash: string;
    rowCount: number;
    transactions: ParsedBankTransaction[];
};

export class BankStatementParseError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "BankStatementParseError";
    }
}

function validateDate(
    value: string,
    rowNumber: number,
): string {
    const date = value.trim();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new BankStatementParseError(
            `Row ${rowNumber}: Date must use YYYY-MM-DD format.`,
        );
    }

    const parsedDate = new Date(
        `${date}T12:00:00.000Z`,
    );

    if (
        Number.isNaN(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== date
    ) {
        throw new BankStatementParseError(
            `Row ${rowNumber}: Invalid transaction date.`,
        );
    }

    return date;
}

function validateDescription(
    value: string,
    rowNumber: number,
): string {
    const description = value.trim();

    if (!description) {
        throw new BankStatementParseError(
            `Row ${rowNumber}: Description is required.`,
        );
    }

    if (description.length > MAX_DESCRIPTION_LENGTH) {
        throw new BankStatementParseError(
            `Row ${rowNumber}: Description exceeds ${MAX_DESCRIPTION_LENGTH} characters.`,
        );
    }

    return description;
}

function validateAmount(
    value: string,
    rowNumber: number,
): Prisma.Decimal {
    const amount = value.trim();

    if (!/^[+-]?\d+(\.\d{1,2})?$/.test(amount)) {
        throw new BankStatementParseError(
            `Row ${rowNumber}: Invalid amount. Use a number with up to two decimal places.`,
        );
    }

    const decimalAmount = new Prisma.Decimal(amount);

    if (decimalAmount.isZero()) {
        throw new BankStatementParseError(
            `Row ${rowNumber}: Transaction amount cannot be zero.`,
        );
    }

    if (
        decimalAmount
            .abs()
            .greaterThan("999999999999.99")
    ) {
        throw new BankStatementParseError(
            `Row ${rowNumber}: Amount exceeds the supported range.`,
        );
    }

    return decimalAmount;
}

export function parseBankStatement(
    fileBuffer: Buffer,
): ParsedBankStatement {
    // 1. Validate file size.

    if (fileBuffer.length === 0) {
        throw new BankStatementParseError(
            "The uploaded CSV file is empty.",
        );
    }

    if (fileBuffer.length > MAX_FILE_SIZE) {
        throw new BankStatementParseError(
            "The CSV file exceeds the maximum size of 5 MB.",
        );
    }

    // 2. Generate a SHA-256 fingerprint.

    const fileHash = createHash("sha256")
        .update(fileBuffer)
        .digest("hex");

    // 3. Decode the file as UTF-8.

    let content: string;

    try {
        content = new TextDecoder("utf-8", {
            fatal: true,
        }).decode(fileBuffer);
    } catch {
        throw new BankStatementParseError(
            "The CSV file must use UTF-8 encoding.",
        );
    }

    // 4. Parse CSV records.

    let records: string[][];

    try {
        records = parse(content, {
            bom: true,
            delimiter: ",",
            skip_empty_lines: true,
            trim: true,
            relax_column_count: false,
            relax_quotes: false,
            max_record_size: 10000,
        }) as string[][];
    } catch {
        throw new BankStatementParseError(
            "Invalid CSV structure. Please check the file format and column count.",
        );
    }

    // 5. Validate the header.

    if (records.length === 0) {
        throw new BankStatementParseError(
            "The CSV file contains no records.",
        );
    }

    const headers = records[0].map((header) =>
        header.trim().toLowerCase(),
    );

    const validHeaders =
        headers.length === EXPECTED_HEADERS.length &&
        EXPECTED_HEADERS.every(
            (header, index) => headers[index] === header,
        );

    if (!validHeaders) {
        throw new BankStatementParseError(
            "Invalid CSV headers. Expected: Date,Description,Amount.",
        );
    }

    // 6. Extract transaction rows.

    const transactionRows = records.slice(1);

    if (transactionRows.length === 0) {
        throw new BankStatementParseError(
            "The CSV file contains no transactions.",
        );
    }

    if (
        transactionRows.length > MAX_TRANSACTION_ROWS
    ) {
        throw new BankStatementParseError(
            `A maximum of ${MAX_TRANSACTION_ROWS} transactions can be imported at once.`,
        );
    }

    // 7. Validate and normalize each transaction.

    const transactions: ParsedBankTransaction[] =
        transactionRows.map((row, index) => {
            const rowNumber = index + 2;

            const date = validateDate(
                row[0],
                rowNumber,
            );

            const description = validateDescription(
                row[1],
                rowNumber,
            );

            const amount = validateAmount(
                row[2],
                rowNumber,
            );

            return {
                rowNumber,
                date,
                description,
                amount: amount.abs().toFixed(2),
                direction: amount.isPositive()
                    ? "CREDIT"
                    : "DEBIT",
            };
        });

    // 8. Return the extracted statement.

    return {
        fileHash,
        rowCount: transactions.length,
        transactions,
    };
}