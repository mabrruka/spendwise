"use client";

import { useState } from "react";
import type { ChangeEvent, FormEvent } from "react";

type Account = {
    id: string;
    name: string;
    type: string;
    currency: string;
};

type ImportFormProps = {
    accounts: Account[];
};

type TransactionType =
    | "INCOME"
    | "EXPENSE"
    | "REFUND"
    | "TRANSFER";

type Confidence = "HIGH" | "MEDIUM" | "LOW";

type ImportStep = "UPLOAD" | "REVIEW" | "CONFIRM";

type ParsedTransaction = {
    rowNumber: number;
    date: string;
    description: string;
    amount: string;
    direction: "CREDIT" | "DEBIT";
    suggestedType: TransactionType;
    suggestedCategory: string;
    confidence: Confidence;
    categorizationReason: string;
};

type ReviewedTransaction = ParsedTransaction & {
    type: TransactionType;
    category: string;
    relatedAccountId: string;
};

type TransferMatch = {
    id: string;
    title: string;
    amount: string;
    date: string;
    alreadyImported: boolean;
};

type PreviewResponse = {
    success: true;

    account: {
        id: string;
        name: string;
        currency: string;
    };

    statement: {
        originalFilename: string;
        fileHash: string;
        fileSize: number;
        rowCount: number;
    };

    summary: {
        totalCredits: string;
        totalDebits: string;
        netMovement: string;
    };

    categorizationSummary: {
        incomeCount: number;
        expenseCount: number;
        refundCount: number;
        transferCount: number;
        highConfidenceCount: number;
        mediumConfidenceCount: number;
        lowConfidenceCount: number;
        requiresAttentionCount: number;
    };

    transactions: ParsedTransaction[];
};

type ConfirmationResponse = {
    success: true;

    statementImport: {
        id: string;
        originalFilename: string;
        importedCount: number;
        createdCount: number;
        matchedTransferCount: number;
    };

    account: {
        id: string;
        name: string;
        currency: string;
        previousBalance: string;
        balance: string;
        balanceChange: string;
    };

    summary: {
        totalIncome: string;
        grossExpenses: string;
        totalRefunds: string;
        netExpenses: string;
        netCashFlow: string;
    };
};

type ErrorResponse = {
    success: false;
    error: string;
};

const MAX_FILE_SIZE = 5 * 1024 * 1024;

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

const DEFAULT_CATEGORIES: Record<TransactionType, string> = {
    INCOME: "Other Income",
    EXPENSE: "Other Expense",
    REFUND: "Other Expense",
    TRANSFER: "Transfer",
};

const TYPE_LABELS: Record<TransactionType, string> = {
    INCOME: "Income",
    EXPENSE: "Expense",
    REFUND: "Refund",
    TRANSFER: "Transfer",
};

const CONFIDENCE_STYLES: Record<Confidence, string> = {
    HIGH: "bg-emerald-100 text-emerald-700",
    MEDIUM: "bg-amber-100 text-amber-700",
    LOW: "bg-red-100 text-red-700",
};

const SAMPLE_CSV = [
    "Date,Description,Amount",
    "2026-12-01,Monthly Salary,2500.00",
    "2026-12-02,Supermarket,-85.50",
    "2026-12-03,Netflix,-15.99",
    "2026-12-04,Amazon Refund,45.00",
    "2026-12-05,Restaurant,-32.50",
    "2026-12-06,Internal Transfer,-200.00",
].join("\r\n");

const PANEL_CLASS =
    "rounded-2xl border border-slate-200 bg-white p-6 shadow-sm";

const INPUT_CLASS =
    "w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 disabled:cursor-not-allowed disabled:bg-slate-100";

const PRIMARY_BUTTON =
    "rounded-xl bg-emerald-600 px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300";

const SECONDARY_BUTTON =
    "rounded-xl border border-slate-300 bg-white px-5 py-3.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

function formatFileSize(bytes: number): string {
    if (bytes < 1024) {
        return `${bytes} B`;
    }

    if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(1)} KB`;
    }

    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// Exact monetary calculations using integer cents.

function toCents(amount: string): bigint {
    const negative = amount.startsWith("-");
    const unsigned = amount.replace(/^[+-]/, "");

    const [whole, fraction = ""] = unsigned.split(".");

    const cents =
        BigInt(whole) * BigInt(100) +
        BigInt(fraction.padEnd(2, "0"));

    return negative ? -cents : cents;
}

function formatCents(
    cents: bigint,
    currency: string,
): string {
    const negative = cents < BigInt(0);
    const absolute = negative ? -cents : cents;

    const whole = absolute / BigInt(100);

    const fraction = (
        absolute % BigInt(100)
    ).toString().padStart(2, "0");

    return (
        `${negative ? "−" : ""}${currency} ` +
        `${whole.toLocaleString("en-US")}.${fraction}`
    );
}

function formatMoney(
    amount: string,
    currency: string,
): string {
    return formatCents(toCents(amount), currency);
}

function getAllowedTypes(
    direction: "CREDIT" | "DEBIT",
): TransactionType[] {
    return direction === "CREDIT"
        ? ["INCOME", "REFUND", "TRANSFER"]
        : ["EXPENSE", "TRANSFER"];
}

function createReviewedTransactions(
    transactions: ParsedTransaction[],
): ReviewedTransaction[] {
    return transactions.map((transaction) => ({
        ...transaction,
        type: transaction.suggestedType,
        category: transaction.suggestedCategory,
        relatedAccountId: "",
    }));
}

function calculateReviewTotals(
    transactions: ReviewedTransaction[],
) {
    let income = BigInt(0);
    let expenses = BigInt(0);
    let refunds = BigInt(0);
    let transferCredits = BigInt(0);
    let transferDebits = BigInt(0);

    let incomeCount = 0;
    let expenseCount = 0;
    let refundCount = 0;
    let transferCount = 0;
    let correctedCount = 0;

    for (const transaction of transactions) {
        const amount = toCents(transaction.amount);

        if (
            transaction.type !== transaction.suggestedType ||
            transaction.category !== transaction.suggestedCategory
        ) {
            correctedCount++;
        }

        switch (transaction.type) {
            case "INCOME":
                income += amount;
                incomeCount++;
                break;

            case "EXPENSE":
                expenses += amount;
                expenseCount++;
                break;

            case "REFUND":
                refunds += amount;
                refundCount++;
                break;

            case "TRANSFER":
                transferCount++;

                if (transaction.direction === "CREDIT") {
                    transferCredits += amount;
                } else {
                    transferDebits += amount;
                }

                break;
        }
    }

    const netExpenses = expenses - refunds;
    const netCashFlow = income - netExpenses;

    return {
        income,
        expenses,
        refunds,
        netExpenses,
        netCashFlow,
        transferCredits,
        transferDebits,
        incomeCount,
        expenseCount,
        refundCount,
        transferCount,
        correctedCount,
    };
}

function WorkflowIndicator({
                               step,
                           }: {
    step: ImportStep;
}) {
    const steps: {
        id: ImportStep;
        label: string;
    }[] = [
        { id: "UPLOAD", label: "Upload" },
        { id: "REVIEW", label: "Review" },
        { id: "CONFIRM", label: "Confirm" },
    ];

    const activeIndex = steps.findIndex(
        (item) => item.id === step,
    );

    return (
        <div className="mt-8 grid grid-cols-3 gap-3">
            {steps.map((item, index) => {
                const active = index === activeIndex;
                const completed = index < activeIndex;

                return (
                    <div
                        key={item.id}
                        aria-current={active ? "step" : undefined}
                        className={`rounded-xl border p-4 ${
                            active
                                ? "border-emerald-300 bg-emerald-50"
                                : completed
                                    ? "border-emerald-100 bg-white"
                                    : "border-slate-200 bg-white"
                        }`}
                    >
                        <p
                            className={`text-xs font-semibold ${
                                active || completed
                                    ? "text-emerald-600"
                                    : "text-slate-400"
                            }`}
                        >
                            {completed
                                ? "✓ COMPLETED"
                                : `STEP ${index + 1}`}
                        </p>

                        <p
                            className={`mt-1 text-sm font-bold ${
                                active || completed
                                    ? "text-emerald-800"
                                    : "text-slate-600"
                            }`}
                        >
                            {item.label}
                        </p>
                    </div>
                );
            })}
        </div>
    );
}

function SummaryCard({
                         label,
                         value,
                         description,
                         color = "text-slate-900",
                     }: {
    label: string;
    value: string;
    description?: string;
    color?: string;
}) {
    return (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-xs font-semibold uppercase text-slate-500">
                {label}
            </p>

            <p className={`mt-2 break-all text-xl font-bold ${color}`}>
                {value}
            </p>

            {description && (
                <p className="mt-2 text-xs text-slate-500">
                    {description}
                </p>
            )}
        </div>
    );
}

export default function ImportForm({
                                       accounts,
                                   }: ImportFormProps) {
    const [step, setStep] = useState<ImportStep>("UPLOAD");

    const [accountId, setAccountId] = useState("");

    const [selectedFile, setSelectedFile] =
        useState<File | null>(null);

    const [error, setError] = useState("");

    const [isLoading, setIsLoading] = useState(false);

    const [preview, setPreview] =
        useState<PreviewResponse | null>(null);

    const [reviewedTransactions, setReviewedTransactions] =
        useState<ReviewedTransaction[]>([]);

    const [reviewConfirmed, setReviewConfirmed] =
        useState(false);

    const [fileInputKey, setFileInputKey] = useState(0);

    const [transferMatches, setTransferMatches] =
        useState<Record<number, TransferMatch[]>>({});

    const [transferChoices, setTransferChoices] =
        useState<Record<number, string>>({});

    const [importResult, setImportResult] =
        useState<ConfirmationResponse | null>(null);

    const selectedAccount = accounts.find(
        (account) => account.id === accountId,
    );

    const eligibleRelatedAccounts = accounts.filter(
        (account) =>
            account.id !== preview?.account.id &&
            account.currency === preview?.account.currency,
    );

    const unresolvedTransferCount =
        reviewedTransactions.filter(
            (transaction) =>
                transaction.type === "TRANSFER" &&
                !eligibleRelatedAccounts.some(
                    (account) =>
                        account.id === transaction.relatedAccountId,
                ),
        ).length;

    const transferRows = reviewedTransactions.filter(
        (row) => row.type === "TRANSFER",
    );

    const allTransfersResolved = transferRows.every((row) => {
        const choice = transferChoices[row.rowNumber];

        if (!choice) return false;

        if (choice === "CREATE") return true;

        return (transferMatches[row.rowNumber] || []).some(
            (match) =>
                match.id === choice &&
                !match.alreadyImported,
        );
    });

    const selectedExistingTransfers = transferRows
        .map((row) => transferChoices[row.rowNumber])
        .filter(
            (choice) => Boolean(choice) && choice !== "CREATE",
        );

    const duplicateTransferSelection =
        new Set(selectedExistingTransfers).size !==
        selectedExistingTransfers.length;

    // ==========================================
    // RESET AND FILE HANDLING
    // ==========================================

    function clearReview() {
        setPreview(null);
        setReviewedTransactions([]);
        setReviewConfirmed(false);
        setTransferMatches({});
        setTransferChoices({});
        setStep("UPLOAD");
    }

    function resetImport() {
        clearReview();
        setSelectedFile(null);
        setAccountId("");
        setError("");
        setImportResult(null);
        setFileInputKey((previous) => previous + 1);
    }

    function handleAccountChange(
        event: ChangeEvent<HTMLSelectElement>,
    ) {
        setAccountId(event.target.value);
        setError("");
        setImportResult(null);
        clearReview();
    }

    function handleFileChange(
        event: ChangeEvent<HTMLInputElement>,
    ) {
        setError("");
        setImportResult(null);
        clearReview();
        setSelectedFile(null);

        const file = event.target.files?.[0];

        if (!file) return;

        if (!file.name.toLowerCase().endsWith(".csv")) {
            setError("Please select a CSV file.");
            event.target.value = "";
            return;
        }

        if (file.size === 0) {
            setError("The selected CSV file is empty.");
            event.target.value = "";
            return;
        }

        if (file.size > MAX_FILE_SIZE) {
            setError(
                "The CSV file exceeds the maximum size of 5 MB.",
            );

            event.target.value = "";
            return;
        }

        setSelectedFile(file);
    }

    function removeFile() {
        setSelectedFile(null);
        setFileInputKey((previous) => previous + 1);
        setError("");
        clearReview();
    }

    function downloadSampleCsv() {
        const blob = new Blob([SAMPLE_CSV], {
            type: "text/csv;charset=utf-8;",
        });

        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");

        link.href = url;
        link.download = "spendwise-sample-statement.csv";

        document.body.appendChild(link);
        link.click();
        link.remove();

        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    // ==========================================
    // EXTRACT AND CATEGORIZE
    // ==========================================

    async function handleSubmit(
        event: FormEvent<HTMLFormElement>,
    ) {
        event.preventDefault();

        if (isLoading) return;

        setError("");
        setImportResult(null);
        clearReview();

        if (!selectedAccount) {
            setError("Please select a financial account.");
            return;
        }

        if (!selectedFile) {
            setError("Please select a CSV bank statement.");
            return;
        }

        setIsLoading(true);

        try {
            const formData = new FormData();

            formData.append("accountId", accountId);
            formData.append("statementFile", selectedFile);

            const response = await fetch(
                "/api/imports/preview",
                {
                    method: "POST",
                    body: formData,
                    cache: "no-store",
                },
            );

            const data: PreviewResponse | ErrorResponse =
                await response.json();

            if (!data || !response.ok || !data.success) {
                throw new Error(
                    data?.success === false
                        ? data.error
                        : "Unable to process the bank statement.",
                );
            }

            if (
                !Array.isArray(data.transactions) ||
                !data.categorizationSummary ||
                !data.statement ||
                !data.summary ||
                !data.account ||
                data.transactions.length === 0 ||
                data.transactions.length !== data.statement.rowCount ||
                data.transactions.some(
                    (transaction) =>
                        !getAllowedTypes(
                            transaction.direction,
                        ).includes(transaction.suggestedType) ||
                        !CATEGORIES[
                            transaction.suggestedType
                            ]?.includes(
                            transaction.suggestedCategory,
                        ) ||
                        !CONFIDENCE_STYLES[
                            transaction.confidence
                            ],
                )
            ) {
                throw new Error(
                    "The server returned incomplete categorization data.",
                );
            }

            setPreview(data);

            setReviewedTransactions(
                createReviewedTransactions(data.transactions),
            );

            setReviewConfirmed(false);
            setStep("REVIEW");

        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Unable to process the statement.",
            );
        } finally {
            setIsLoading(false);
        }
    }

    // ==========================================
    // TRANSACTION REVIEW
    // ==========================================

    function updateTransactionType(
        rowNumber: number,
        type: TransactionType,
    ) {
        if (isLoading) return;

        setReviewedTransactions((previous) =>
            previous.map((transaction) => {
                if (
                    transaction.rowNumber !== rowNumber ||
                    !getAllowedTypes(
                        transaction.direction,
                    ).includes(type)
                ) {
                    return transaction;
                }

                return {
                    ...transaction,
                    type,

                    relatedAccountId:
                        type === transaction.type
                            ? transaction.relatedAccountId
                            : "",

                    category: CATEGORIES[type].includes(
                        transaction.category,
                    )
                        ? transaction.category
                        : DEFAULT_CATEGORIES[type],
                };
            }),
        );

        setReviewConfirmed(false);
        setError("");
    }

    function updateTransactionCategory(
        rowNumber: number,
        category: string,
    ) {
        if (isLoading) return;

        setReviewedTransactions((previous) =>
            previous.map((transaction) => {
                if (
                    transaction.rowNumber !== rowNumber ||
                    !CATEGORIES[
                        transaction.type
                        ].includes(category)
                ) {
                    return transaction;
                }

                return {
                    ...transaction,
                    category,
                };
            }),
        );

        setReviewConfirmed(false);
        setError("");
    }

    function updateRelatedAccount(
        rowNumber: number,
        relatedAccountId: string,
    ) {
        if (!preview || isLoading) return;

        const validAccount =
            relatedAccountId === "" ||
            eligibleRelatedAccounts.some(
                (account) => account.id === relatedAccountId,
            );

        if (!validAccount) return;

        setReviewedTransactions((previous) =>
            previous.map((transaction) =>
                transaction.rowNumber === rowNumber &&
                transaction.type === "TRANSFER"
                    ? {
                        ...transaction,
                        relatedAccountId,
                    }
                    : transaction,
            ),
        );

        setReviewConfirmed(false);
        setError("");
    }

    function resetSuggestedCategories() {
        if (!preview || isLoading) return;

        setReviewedTransactions(
            createReviewedTransactions(preview.transactions),
        );

        setReviewConfirmed(false);
        setTransferMatches({});
        setTransferChoices({});
        setError("");
    }

    // ==========================================
    // FIND EXISTING TRANSFERS
    // ==========================================

    async function prepareConfirmation() {
        if (
            !preview ||
            !reviewConfirmed ||
            isLoading ||
            unresolvedTransferCount > 0
        ) {
            return;
        }

        setIsLoading(true);
        setError("");
        setTransferMatches({});
        setTransferChoices({});

        try {
            const matches: Record<number, TransferMatch[]> = {};

            for (const row of transferRows) {
                const response = await fetch(
                    "/api/imports/transfers",
                    {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                        },
                        cache: "no-store",

                        body: JSON.stringify({
                            accountId: preview.account.id,
                            relatedAccountId: row.relatedAccountId,
                            direction: row.direction,
                            amount: row.amount,
                            date: row.date,
                        }),
                    },
                );

                const data = await response.json();

                if (
                    !response.ok ||
                    !data.success ||
                    !Array.isArray(data.matches)
                ) {
                    throw new Error(
                        data.error ||
                        "Unable to verify existing transfers.",
                    );
                }

                matches[row.rowNumber] = data.matches;
            }

            setTransferMatches(matches);
            setStep("CONFIRM");

        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Transfer verification failed.",
            );
        } finally {
            setIsLoading(false);
        }
    }

    function updateTransferChoice(
        rowNumber: number,
        choice: string,
    ) {
        if (isLoading) return;

        const validChoice =
            choice === "" ||
            choice === "CREATE" ||
            (transferMatches[rowNumber] || []).some(
                (match) =>
                    match.id === choice &&
                    !match.alreadyImported,
            );

        if (!validChoice) return;

        setTransferChoices((previous) => ({
            ...previous,
            [rowNumber]: choice,
        }));

        setError("");
    }

    function backToReview() {
        if (isLoading) return;

        setReviewConfirmed(false);
        setTransferMatches({});
        setTransferChoices({});
        setError("");
        setStep("REVIEW");
    }

    // ==========================================
    // CONFIRM AND SAVE IMPORT
    // ==========================================

    async function confirmImport() {
        if (
            !preview ||
            !selectedFile ||
            !reviewConfirmed ||
            isLoading ||
            step !== "CONFIRM"
        ) {
            return;
        }

        if (
            unresolvedTransferCount > 0 ||
            !allTransfersResolved
        ) {
            setError("Resolve all transfers before importing.");
            return;
        }

        if (duplicateTransferSelection) {
            setError(
                "The same existing transfer cannot be matched to multiple rows.",
            );
            return;
        }

        setIsLoading(true);
        setError("");

        try {
            const formData = new FormData();

            formData.append("accountId", preview.account.id);

            formData.append("statementFile", selectedFile);

            formData.append(
                "fileHash",
                preview.statement.fileHash,
            );

            formData.append(
                "currency",
                preview.account.currency,
            );

            formData.append("reviewConfirmed", "true");

            formData.append(
                "reviewedTransactions",
                JSON.stringify(
                    reviewedTransactions.map((row) => {
                        const choice =
                            transferChoices[row.rowNumber];

                        return {
                            rowNumber: row.rowNumber,
                            type: row.type,
                            category: row.category,
                            relatedAccountId: row.relatedAccountId,

                            transferAction:
                                row.type !== "TRANSFER"
                                    ? ""
                                    : choice === "CREATE"
                                        ? "CREATE"
                                        : "MATCH",

                            existingTransferId:
                                row.type === "TRANSFER" &&
                                choice !== "CREATE"
                                    ? choice
                                    : "",
                        };
                    }),
                ),
            );

            const response = await fetch(
                "/api/imports/confirm",
                {
                    method: "POST",
                    body: formData,
                    cache: "no-store",
                },
            );

            const data: ConfirmationResponse | ErrorResponse =
                await response.json();

            if (!response.ok || !data.success) {
                throw new Error(
                    data.success === false
                        ? data.error
                        : "Unable to complete the import.",
                );
            }

            resetImport();
            setImportResult(data);

        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Unable to confirm the import.",
            );
        } finally {
            setIsLoading(false);
        }
    }

    // ==========================================
    // SUCCESS SCREEN
    // ==========================================

    if (importResult) {
        const currency = importResult.account.currency;

        return (
            <div className="mt-8 space-y-6">
                <div
                    role="status"
                    className="rounded-2xl border border-emerald-200 bg-emerald-50 p-8"
                >
                    <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700">
                        ✓
                    </div>

                    <h2 className="mt-4 text-2xl font-bold text-emerald-900">
                        Import successful
                    </h2>

                    <p className="mt-2 text-sm leading-6 text-emerald-700">
                        Your bank statement has been imported.
                        Your transactions and account balances
                        have been updated.
                    </p>

                    <p className="mt-3 break-all text-sm font-semibold text-emerald-900">
                        {importResult.statementImport.originalFilename}
                    </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <SummaryCard
                        label="Imported rows"
                        value={String(
                            importResult.statementImport.importedCount,
                        )}
                    />

                    <SummaryCard
                        label="New transactions"
                        value={String(
                            importResult.statementImport.createdCount,
                        )}
                    />

                    <SummaryCard
                        label="Matched transfers"
                        value={String(
                            importResult.statementImport.matchedTransferCount,
                        )}
                        description="No duplicate balance updates"
                    />
                </div>

                <div className={PANEL_CLASS}>
                    <h3 className="text-lg font-bold text-slate-900">
                        Account balance
                    </h3>

                    <p className="mt-1 text-sm text-slate-500">
                        {importResult.account.name}
                    </p>

                    <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <SummaryCard
                            label="Previous balance"
                            value={formatMoney(
                                importResult.account.previousBalance,
                                currency,
                            )}
                        />

                        <SummaryCard
                            label="Balance change"
                            value={formatMoney(
                                importResult.account.balanceChange,
                                currency,
                            )}
                        />

                        <SummaryCard
                            label="New balance"
                            value={formatMoney(
                                importResult.account.balance,
                                currency,
                            )}
                            color="text-emerald-600"
                        />
                    </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <SummaryCard
                        label="Income"
                        value={formatMoney(
                            importResult.summary.totalIncome,
                            currency,
                        )}
                        color="text-emerald-600"
                    />

                    <SummaryCard
                        label="Gross expenses"
                        value={formatMoney(
                            importResult.summary.grossExpenses,
                            currency,
                        )}
                        color="text-red-600"
                    />

                    <SummaryCard
                        label="Refunds"
                        value={formatMoney(
                            importResult.summary.totalRefunds,
                            currency,
                        )}
                        color="text-sky-600"
                    />

                    <SummaryCard
                        label="Net expenses"
                        value={formatMoney(
                            importResult.summary.netExpenses,
                            currency,
                        )}
                    />

                    <SummaryCard
                        label="Net cash flow"
                        value={formatMoney(
                            importResult.summary.netCashFlow,
                            currency,
                        )}
                        description="Income minus net expenses"
                    />
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                    The original statement file is not permanently
                    stored. Identical statement uploads are blocked
                    to prevent duplicate imports.
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <button
                        type="button"
                        onClick={resetImport}
                        className={SECONDARY_BUTTON}
                    >
                        Import another statement
                    </button>

                    <a
                        href="/transactions"
                        className={`${PRIMARY_BUTTON} text-center`}
                    >
                        View transactions
                    </a>
                </div>

                <a
                    href="/dashboard"
                    className="block text-center text-sm font-semibold text-slate-600 hover:text-emerald-600"
                >
                    Return to dashboard
                </a>
            </div>
        );
    }

    // ==========================================
    // REVIEW AND CONFIRMATION
    // ==========================================

    if (preview && step !== "UPLOAD") {
        const currency = preview.account.currency;

        const totals = calculateReviewTotals(
            reviewedTransactions,
        );

        const isConfirmStep = step === "CONFIRM";

        const controlsDisabled = isConfirmStep || isLoading;

        const attentionCount =
            reviewedTransactions.filter(
                (transaction) =>
                    transaction.confidence === "LOW" ||
                    transaction.type === "REFUND" ||
                    transaction.type === "TRANSFER",
            ).length;

        return (
            <>
                <WorkflowIndicator step={step} />

                <div
                    className="mt-6 space-y-6"
                    aria-busy={isLoading}
                >
                    {/* Extraction status */}

                    <div
                        role="status"
                        className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6"
                    >
                        <h2 className="text-lg font-bold text-emerald-900">
                            {isConfirmStep
                                ? "Review completed"
                                : "Statement extracted successfully"}
                        </h2>

                        <p className="mt-2 text-sm text-emerald-700">
                            {preview.statement.rowCount} transactions
                            {isConfirmStep
                                ? " reviewed."
                                : " extracted and automatically categorized."}
                        </p>
                    </div>

                    {/* Statement information */}

                    <div className={PANEL_CLASS}>
                        <h2 className="text-lg font-bold text-slate-900">
                            Statement information
                        </h2>

                        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                            {[
                                {
                                    label: "File name",
                                    value: preview.statement.originalFilename,
                                },
                                {
                                    label: "Financial account",
                                    value: preview.account.name,
                                },
                                {
                                    label: "File size",
                                    value: formatFileSize(
                                        preview.statement.fileSize,
                                    ),
                                },
                                {
                                    label: "Account currency",
                                    value: currency,
                                },
                            ].map((item) => (
                                <div key={item.label}>
                                    <p className="text-xs font-semibold uppercase text-slate-500">
                                        {item.label}
                                    </p>

                                    <p className="mt-1 break-all text-sm font-semibold text-slate-800">
                                        {item.value}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Raw statement totals */}

                    <div>
                        <h2 className="mb-3 text-lg font-bold text-slate-900">
                            Raw statement totals
                        </h2>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <SummaryCard
                                label="Total credits"
                                value={formatMoney(
                                    preview.summary.totalCredits,
                                    currency,
                                )}
                                description="Incoming money"
                                color="text-emerald-600"
                            />

                            <SummaryCard
                                label="Total debits"
                                value={formatMoney(
                                    preview.summary.totalDebits,
                                    currency,
                                )}
                                description="Outgoing money"
                                color="text-red-600"
                            />

                            <SummaryCard
                                label="Net account movement"
                                value={formatMoney(
                                    preview.summary.netMovement,
                                    currency,
                                )}
                                description="Credits minus debits"
                            />
                        </div>
                    </div>

                    {/* Reviewed financial summary */}

                    <div>
                        <h2 className="mb-3 text-lg font-bold text-slate-900">
                            Reviewed financial summary
                        </h2>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            <SummaryCard
                                label="Income"
                                value={formatCents(
                                    totals.income,
                                    currency,
                                )}
                                description={`${totals.incomeCount} transactions`}
                                color="text-emerald-600"
                            />

                            <SummaryCard
                                label="Gross expenses"
                                value={formatCents(
                                    totals.expenses,
                                    currency,
                                )}
                                description={`${totals.expenseCount} transactions`}
                                color="text-red-600"
                            />

                            <SummaryCard
                                label="Refunds"
                                value={formatCents(
                                    totals.refunds,
                                    currency,
                                )}
                                description={`${totals.refundCount} transactions`}
                                color="text-sky-600"
                            />

                            <SummaryCard
                                label="Net expenses"
                                value={formatCents(
                                    totals.netExpenses,
                                    currency,
                                )}
                                description="Gross expenses minus refunds"
                            />

                            <SummaryCard
                                label="Net cash flow"
                                value={formatCents(
                                    totals.netCashFlow,
                                    currency,
                                )}
                                description="Income minus net expenses"
                                color={
                                    totals.netCashFlow >= BigInt(0)
                                        ? "text-emerald-600"
                                        : "text-red-600"
                                }
                            />

                            <SummaryCard
                                label="Internal transfers"
                                value={String(totals.transferCount)}
                                description="Excluded from net cash flow"
                            />
                        </div>

                        <p className="mt-3 text-xs leading-5 text-slate-500">
                            These totals reflect the reviewed
                            statement classifications.
                            Matched transfers will not change
                            balances again. Net cash flow does
                            not represent total savings.
                        </p>
                    </div>

                    {/* Categorization overview */}

                    <div className={PANEL_CLASS}>
                        <h2 className="text-lg font-bold text-slate-900">
                            Categorization overview
                        </h2>

                        <p className="mt-2 text-xs leading-5 text-slate-500">
                            Confidence levels describe the original
                            automatic suggestions, not measured
                            probabilities or verified accuracy.
                        </p>

                        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                            {[
                                {
                                    label: "High confidence",
                                    count: preview.categorizationSummary.highConfidenceCount,
                                    color: "text-emerald-600",
                                },
                                {
                                    label: "Medium confidence",
                                    count: preview.categorizationSummary.mediumConfidenceCount,
                                    color: "text-amber-600",
                                },
                                {
                                    label: "Low confidence",
                                    count: preview.categorizationSummary.lowConfidenceCount,
                                    color: "text-red-600",
                                },
                                {
                                    label: "Corrected",
                                    count: totals.correctedCount,
                                    color: "text-sky-600",
                                },
                            ].map((item) => (
                                <div
                                    key={item.label}
                                    className="rounded-xl bg-slate-50 p-4"
                                >
                                    <p className="text-xs text-slate-500">
                                        {item.label}
                                    </p>

                                    <p className={`mt-1 text-2xl font-bold ${item.color}`}>
                                        {item.count}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </div>

                    {attentionCount > 0 && !isConfirmStep && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5">
                            <h3 className="text-sm font-bold text-amber-900">
                                {attentionCount} transactions require
                                particular attention
                            </h3>

                            <p className="mt-2 text-xs leading-6 text-amber-800">
                                Review low-confidence suggestions,
                                refunds and internal transfers.
                                Refund categories should match
                                their original expenses.
                                Select the related account
                                for each internal transfer.
                            </p>
                        </div>
                    )}

                    {/* Editable transaction table */}

                    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 p-5">
                            <div>
                                <h2 className="text-lg font-bold text-slate-900">
                                    {isConfirmStep
                                        ? "Final transaction preview"
                                        : "Review transactions"}
                                </h2>

                                <p className="mt-1 text-sm text-slate-500">
                                    {isConfirmStep
                                        ? "Verify your reviewed classifications."
                                        : "Correct transaction types and categories before importing."}
                                </p>
                            </div>

                            {!isConfirmStep && (
                                <button
                                    type="button"
                                    disabled={isLoading}
                                    onClick={resetSuggestedCategories}
                                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                >
                                    Reset suggestions
                                </button>
                            )}
                        </div>

                        <div className="max-h-[650px] overflow-auto">
                            <table className="w-full min-w-[950px] text-left text-sm">
                                <thead className="sticky top-0 z-10 bg-slate-50">
                                <tr className="border-b border-slate-200 text-xs font-semibold uppercase text-slate-500">
                                    <th className="px-4 py-4">
                                        Date
                                    </th>

                                    <th className="px-4 py-4">
                                        Description
                                    </th>

                                    <th className="px-4 py-4 text-right">
                                        Amount
                                    </th>

                                    <th className="px-4 py-4">
                                        Type
                                    </th>

                                    <th className="px-4 py-4">
                                        Category
                                    </th>

                                    <th className="px-4 py-4">
                                        Confidence
                                    </th>
                                </tr>
                                </thead>

                                <tbody className="divide-y divide-slate-100">
                                {reviewedTransactions.map(
                                    (transaction) => {
                                        const corrected =
                                            transaction.type !==
                                            transaction.suggestedType ||
                                            transaction.category !==
                                            transaction.suggestedCategory;

                                        return (
                                            <tr
                                                key={transaction.rowNumber}
                                                className="align-top hover:bg-slate-50"
                                            >
                                                <td className="whitespace-nowrap px-4 py-4 text-slate-600">
                                                    {transaction.date}

                                                    <p className="mt-1 text-xs text-slate-400">
                                                        Row {transaction.rowNumber}
                                                    </p>
                                                </td>

                                                <td className="max-w-[280px] break-words px-4 py-4">
                                                    <p className="font-medium text-slate-800">
                                                        {transaction.description}
                                                    </p>

                                                    <p className="mt-1 text-xs text-slate-500">
                                                        {transaction.direction === "CREDIT"
                                                            ? "Credit"
                                                            : "Debit"}
                                                    </p>

                                                    {corrected && (
                                                        <p className="mt-2 text-xs font-semibold text-sky-600">
                                                            Manually corrected
                                                        </p>
                                                    )}

                                                    {transaction.type === "REFUND" && (
                                                        <p className="mt-2 text-xs leading-5 text-sky-700">
                                                            Verify original expense category.
                                                        </p>
                                                    )}

                                                    {transaction.type === "TRANSFER" && (
                                                        <div className="mt-3 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
                                                            <p className="text-xs font-bold text-amber-900">
                                                                {transaction.direction === "DEBIT"
                                                                    ? "Outgoing transfer"
                                                                    : "Incoming transfer"}
                                                            </p>

                                                            <p className="text-xs text-amber-800">
                                                                {transaction.direction === "DEBIT"
                                                                    ? "From"
                                                                    : "To"}
                                                                : {preview.account.name}
                                                            </p>

                                                            <label
                                                                htmlFor={`related-account-${transaction.rowNumber}`}
                                                                className="block text-xs font-semibold text-amber-900"
                                                            >
                                                                {transaction.direction === "DEBIT"
                                                                    ? "Destination account"
                                                                    : "Source account"}
                                                            </label>

                                                            <select
                                                                id={`related-account-${transaction.rowNumber}`}
                                                                value={transaction.relatedAccountId}
                                                                disabled={
                                                                    controlsDisabled ||
                                                                    eligibleRelatedAccounts.length === 0
                                                                }
                                                                onChange={(event) =>
                                                                    updateRelatedAccount(
                                                                        transaction.rowNumber,
                                                                        event.target.value,
                                                                    )
                                                                }
                                                                className="w-full min-w-[160px] rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs outline-none disabled:bg-slate-100"
                                                            >
                                                                <option value="">
                                                                    Select related account
                                                                </option>

                                                                {eligibleRelatedAccounts.map(
                                                                    (account) => (
                                                                        <option
                                                                            key={account.id}
                                                                            value={account.id}
                                                                        >
                                                                            {account.name} ({account.currency})
                                                                        </option>
                                                                    ),
                                                                )}
                                                            </select>

                                                            {eligibleRelatedAccounts.length === 0 ? (
                                                                <div className="space-y-2">
                                                                    <p className="text-xs text-red-700">
                                                                        No other account uses {currency}.
                                                                    </p>

                                                                    <a
                                                                        href="/accounts/new"
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        className="text-xs font-semibold text-emerald-700 underline"
                                                                    >
                                                                        Create another account
                                                                    </a>

                                                                    <p className="text-xs text-slate-500">
                                                                        Restart the import after creating an account.
                                                                    </p>
                                                                </div>
                                                            ) : transaction.relatedAccountId ? (
                                                                <p className="text-xs text-emerald-700">
                                                                    Related account selected.
                                                                </p>
                                                            ) : (
                                                                <p className="text-xs text-red-700">
                                                                    Related account required.
                                                                </p>
                                                            )}
                                                        </div>
                                                    )}
                                                </td>

                                                <td
                                                    className={`whitespace-nowrap px-4 py-4 text-right font-semibold ${
                                                        transaction.direction === "CREDIT"
                                                            ? "text-emerald-600"
                                                            : "text-red-600"
                                                    }`}
                                                >
                                                    {transaction.direction === "CREDIT"
                                                        ? "+"
                                                        : "−"}

                                                    {formatMoney(
                                                        transaction.amount,
                                                        currency,
                                                    )}
                                                </td>

                                                <td className="px-4 py-4">
                                                    <select
                                                        aria-label={`Transaction type for row ${transaction.rowNumber}`}
                                                        value={transaction.type}
                                                        disabled={controlsDisabled}
                                                        onChange={(event) =>
                                                            updateTransactionType(
                                                                transaction.rowNumber,
                                                                event.target.value as TransactionType,
                                                            )
                                                        }
                                                        className="w-full min-w-[110px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none disabled:bg-slate-100"
                                                    >
                                                        {getAllowedTypes(
                                                            transaction.direction,
                                                        ).map((type) => (
                                                            <option
                                                                key={type}
                                                                value={type}
                                                            >
                                                                {TYPE_LABELS[type]}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </td>

                                                <td className="px-4 py-4">
                                                    <select
                                                        aria-label={`Category for row ${transaction.rowNumber}`}
                                                        value={transaction.category}
                                                        disabled={controlsDisabled}
                                                        onChange={(event) =>
                                                            updateTransactionCategory(
                                                                transaction.rowNumber,
                                                                event.target.value,
                                                            )
                                                        }
                                                        className="w-full min-w-[150px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none disabled:bg-slate-100"
                                                    >
                                                        {CATEGORIES[
                                                            transaction.type
                                                            ].map((category) => (
                                                            <option
                                                                key={category}
                                                                value={category}
                                                            >
                                                                {category}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </td>

                                                <td className="max-w-[220px] px-4 py-4">
                                                        <span
                                                            className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
                                                                CONFIDENCE_STYLES[
                                                                    transaction.confidence
                                                                    ]
                                                            }`}
                                                        >
                                                            {transaction.confidence}
                                                        </span>

                                                    <p className="mt-2 text-xs leading-5 text-slate-500">
                                                        {transaction.categorizationReason}
                                                    </p>

                                                    {corrected && (
                                                        <p className="mt-1 text-xs text-slate-400">
                                                            Original suggestion
                                                        </p>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    },
                                )}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* Transfer summary */}

                    {totals.transferCount > 0 && (
                        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
                            <h3 className="text-sm font-bold text-amber-900">
                                Internal transfers
                            </h3>

                            <div className="mt-4 grid grid-cols-2 gap-4">
                                <div>
                                    <p className="text-xs text-amber-700">
                                        Incoming transfers
                                    </p>

                                    <p className="mt-1 font-bold text-amber-900">
                                        {formatCents(
                                            totals.transferCredits,
                                            currency,
                                        )}
                                    </p>
                                </div>

                                <div>
                                    <p className="text-xs text-amber-700">
                                        Outgoing transfers
                                    </p>

                                    <p className="mt-1 font-bold text-amber-900">
                                        {formatCents(
                                            totals.transferDebits,
                                            currency,
                                        )}
                                    </p>
                                </div>
                            </div>

                            <p className="mt-3 text-xs leading-6 text-amber-800">
                                Transfers are excluded from income
                                and expense calculations.
                            </p>

                            {unresolvedTransferCount > 0 && (
                                <p className="mt-2 text-sm font-semibold text-red-700">
                                    {unresolvedTransferCount} transfer(s)
                                    require a related account.
                                </p>
                            )}
                        </div>
                    )}

                    {/* Review actions */}

                    {!isConfirmStep ? (
                        <>
                            <div className={PANEL_CLASS}>
                                <label className="flex cursor-pointer items-start gap-3">
                                    <input
                                        type="checkbox"
                                        checked={reviewConfirmed}
                                        disabled={isLoading}
                                        onChange={(event) =>
                                            setReviewConfirmed(
                                                event.target.checked,
                                            )
                                        }
                                        className="mt-1 h-4 w-4 shrink-0 accent-emerald-600"
                                    />

                                    <span>
                                        <span className="block text-sm font-semibold text-slate-800">
                                            I have reviewed the extracted transactions.
                                        </span>

                                        <span className="mt-1 block text-xs leading-5 text-slate-500">
                                            I have checked the dates,
                                            descriptions, amounts,
                                            transaction types, categories
                                            and related transfer accounts.
                                        </span>
                                    </span>
                                </label>
                            </div>

                            {error && (
                                <div
                                    role="alert"
                                    className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
                                >
                                    {error}
                                </div>
                            )}

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <button
                                    type="button"
                                    disabled={isLoading}
                                    onClick={resetImport}
                                    className={SECONDARY_BUTTON}
                                >
                                    Cancel import
                                </button>

                                <button
                                    type="button"
                                    disabled={
                                        isLoading ||
                                        !reviewConfirmed ||
                                        unresolvedTransferCount > 0
                                    }
                                    onClick={prepareConfirmation}
                                    className={PRIMARY_BUTTON}
                                >
                                    {isLoading
                                        ? "Checking transfers..."
                                        : "Continue to confirmation"}
                                </button>
                            </div>
                        </>
                    ) : (
                        <>
                            {/* Transfer reconciliation */}

                            <div className={PANEL_CLASS}>
                                <h3 className="text-lg font-bold text-slate-900">
                                    Final confirmation
                                </h3>

                                <p className="mt-2 text-sm leading-6 text-slate-500">
                                    Confirm your reviewed transactions.
                                    New transfers update both accounts.
                                    Matching an existing transfer
                                    does not update balances again.
                                </p>

                                {transferRows.length === 0 && (
                                    <p className="mt-4 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-700">
                                        All transactions are ready to import.
                                    </p>
                                )}

                                {transferRows.map((row) => {
                                    const matches =
                                        transferMatches[row.rowNumber] || [];

                                    const relatedAccount =
                                        accounts.find(
                                            (account) =>
                                                account.id === row.relatedAccountId,
                                        );

                                    const fromName =
                                        row.direction === "DEBIT"
                                            ? preview.account.name
                                            : relatedAccount?.name;

                                    const toName =
                                        row.direction === "DEBIT"
                                            ? relatedAccount?.name
                                            : preview.account.name;

                                    const choice =
                                        transferChoices[row.rowNumber] || "";

                                    return (
                                        <div
                                            key={row.rowNumber}
                                            className="mt-4 rounded-xl border border-slate-200 p-4"
                                        >
                                            <p className="font-semibold text-slate-800">
                                                {row.description}
                                            </p>

                                            <p className="mt-1 text-xs text-slate-500">
                                                Row {row.rowNumber} · {row.date}
                                            </p>

                                            <p className="mt-2 text-sm font-semibold text-slate-700">
                                                {fromName} → {toName}
                                            </p>

                                            <p className="mt-1 text-lg font-bold text-slate-900">
                                                {formatMoney(
                                                    row.amount,
                                                    currency,
                                                )}
                                            </p>

                                            {matches.length > 0 ? (
                                                <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                                                    Possible existing transfers
                                                    were found with matching
                                                    accounts, amount and a date
                                                    within one day.
                                                    Only create a new transfer
                                                    if this is a separate transaction.
                                                </div>
                                            ) : (
                                                <p className="mt-3 text-xs text-slate-500">
                                                    No potential existing transfers found.
                                                </p>
                                            )}

                                            <label
                                                htmlFor={`transfer-choice-${row.rowNumber}`}
                                                className="mt-4 block text-xs font-semibold text-slate-700"
                                            >
                                                Transfer resolution
                                            </label>

                                            <select
                                                id={`transfer-choice-${row.rowNumber}`}
                                                value={choice}
                                                disabled={isLoading}
                                                onChange={(event) =>
                                                    updateTransferChoice(
                                                        row.rowNumber,
                                                        event.target.value,
                                                    )
                                                }
                                                className={`mt-2 ${INPUT_CLASS}`}
                                            >
                                                <option value="">
                                                    Choose an action
                                                </option>

                                                {matches.map((match) => {
                                                    const usedByAnotherRow =
                                                        transferRows.some(
                                                            (otherRow) =>
                                                                otherRow.rowNumber !==
                                                                row.rowNumber &&
                                                                transferChoices[
                                                                    otherRow.rowNumber
                                                                    ] === match.id,
                                                        );

                                                    return (
                                                        <option
                                                            key={match.id}
                                                            value={match.id}
                                                            disabled={
                                                                match.alreadyImported ||
                                                                usedByAnotherRow
                                                            }
                                                        >
                                                            {match.title} — {match.date}
                                                            {match.alreadyImported
                                                                ? " (Already imported)"
                                                                : usedByAnotherRow
                                                                    ? " (Already selected)"
                                                                    : " (Match existing)"}
                                                        </option>
                                                    );
                                                })}

                                                <option value="CREATE">
                                                    Create a new transfer
                                                </option>
                                            </select>

                                            {choice === "CREATE" && (
                                                <p className="mt-2 text-xs leading-5 text-amber-700">
                                                    A new transfer will be created
                                                    and both account balances
                                                    will be updated.
                                                </p>
                                            )}

                                            {choice && choice !== "CREATE" && (
                                                <p className="mt-2 text-xs leading-5 text-emerald-700">
                                                    This statement row will be
                                                    linked to an existing transfer.
                                                    No additional balance change.
                                                </p>
                                            )}
                                        </div>
                                    );
                                })}

                                {transferRows.length > 0 && (
                                    <p className="mt-4 text-sm font-semibold text-slate-700">
                                        {
                                            transferRows.filter(
                                                (row) =>
                                                    Boolean(
                                                        transferChoices[
                                                            row.rowNumber
                                                            ],
                                                    ),
                                            ).length
                                        }
                                        {" / "}
                                        {transferRows.length} transfers resolved
                                    </p>
                                )}
                            </div>

                            {duplicateTransferSelection && (
                                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                                    An existing transfer cannot be
                                    matched to multiple rows in
                                    the same statement.
                                </div>
                            )}

                            {error && (
                                <div
                                    role="alert"
                                    className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
                                >
                                    {error}
                                </div>
                            )}

                            {isLoading && (
                                <div
                                    role="status"
                                    className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-800"
                                >
                                    Saving your reviewed transactions.
                                    Please wait and do not close this page.
                                </div>
                            )}

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <button
                                    type="button"
                                    disabled={isLoading}
                                    onClick={backToReview}
                                    className={SECONDARY_BUTTON}
                                >
                                    ← Back to review
                                </button>

                                <button
                                    type="button"
                                    onClick={confirmImport}
                                    disabled={
                                        isLoading ||
                                        !reviewConfirmed ||
                                        unresolvedTransferCount > 0 ||
                                        !allTransfersResolved ||
                                        duplicateTransferSelection
                                    }
                                    className={PRIMARY_BUTTON}
                                >
                                    {isLoading
                                        ? "Importing transactions..."
                                        : "Confirm import"}
                                </button>
                            </div>

                            <button
                                type="button"
                                disabled={isLoading}
                                onClick={resetImport}
                                className="w-full text-center text-sm font-semibold text-red-600 hover:text-red-700 disabled:opacity-50"
                            >
                                Cancel import
                            </button>
                        </>
                    )}

                    <p className="text-center text-xs leading-5 text-slate-500">
                        Transactions are saved only when the final
                        import is successfully confirmed.
                    </p>
                </div>
            </>
        );
    }

    // ==========================================
    // UPLOAD FORM
    // ==========================================

    return (
        <>
            <WorkflowIndicator step="UPLOAD" />

            <form
                onSubmit={handleSubmit}
                aria-busy={isLoading}
                className="mt-6 space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"
            >
                {/* Account selection */}

                <div>
                    <label
                        htmlFor="accountId"
                        className="mb-2 block text-sm font-semibold text-slate-700"
                    >
                        Financial account
                    </label>

                    <select
                        id="accountId"
                        name="accountId"
                        value={accountId}
                        onChange={handleAccountChange}
                        required
                        disabled={isLoading}
                        className={INPUT_CLASS}
                    >
                        <option value="">
                            Select a financial account
                        </option>

                        {accounts.map((account) => (
                            <option
                                key={account.id}
                                value={account.id}
                            >
                                {account.name} ({account.currency})
                            </option>
                        ))}
                    </select>

                    <p className="mt-2 text-xs leading-5 text-slate-500">
                        Choose the account that belongs to the
                        uploaded bank statement.
                    </p>

                    {selectedAccount && (
                        <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50 p-4">
                            <p className="text-xs font-semibold text-emerald-600">
                                SELECTED ACCOUNT
                            </p>

                            <p className="mt-1 text-sm font-bold text-emerald-900">
                                {selectedAccount.name}
                            </p>

                            <p className="mt-1 text-xs text-emerald-700">
                                {selectedAccount.type} ·{" "}
                                {selectedAccount.currency}
                            </p>

                            <p className="mt-2 text-xs leading-5 text-emerald-700">
                                Statement amounts will be interpreted
                                in {selectedAccount.currency}.
                                No currency conversion is performed.
                            </p>
                        </div>
                    )}
                </div>

                {/* File upload */}

                <div>
                    <label
                        htmlFor="statementFile"
                        className="mb-2 block text-sm font-semibold text-slate-700"
                    >
                        CSV bank statement
                    </label>

                    <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center hover:border-emerald-400">
                        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                            <svg
                                xmlns="http://www.w3.org/2000/svg"
                                width="24"
                                height="24"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                            >
                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
                                <path d="M14 2v6h6" />
                                <path d="M12 18v-6" />
                                <path d="m9 15 3-3 3 3" />
                            </svg>
                        </div>

                        <p className="mt-4 text-sm font-semibold text-slate-800">
                            Select your bank statement
                        </p>

                        <p className="mt-1 text-xs text-slate-500">
                            CSV files only · Maximum 5 MB
                        </p>

                        <input
                            key={fileInputKey}
                            id="statementFile"
                            name="statementFile"
                            type="file"
                            accept=".csv,text/csv"
                            onChange={handleFileChange}
                            disabled={isLoading}
                            className="mt-5 block w-full cursor-pointer rounded-xl border border-slate-200 bg-white text-sm text-slate-600 file:mr-4 file:cursor-pointer file:border-0 file:bg-emerald-600 file:px-4 file:py-3 file:text-sm file:font-semibold file:text-white hover:file:bg-emerald-700 disabled:opacity-60"
                        />
                    </div>

                    {selectedFile && (
                        <div className="mt-3 flex items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                            <div className="min-w-0">
                                <p className="text-xs font-semibold text-emerald-600">
                                    FILE SELECTED
                                </p>

                                <p className="mt-1 break-all text-sm font-semibold text-emerald-900">
                                    {selectedFile.name}
                                </p>

                                <p className="mt-1 text-xs text-emerald-700">
                                    {formatFileSize(selectedFile.size)}
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={removeFile}
                                disabled={isLoading}
                                className="shrink-0 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                            >
                                Remove
                            </button>
                        </div>
                    )}
                </div>

                {/* Supported CSV format */}

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
                    <h2 className="text-sm font-bold text-slate-800">
                        Supported CSV format
                    </h2>

                    <p className="mt-2 text-xs leading-5 text-slate-500">
                        Your statement must contain the following
                        three columns in this order:
                    </p>

                    <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white p-3">
                        <pre className="text-xs leading-6 text-slate-700">
                            {"Date,Description,Amount\n"}
                            {"2026-12-01,Salary,2500.00\n"}
                            {"2026-12-02,Shopping,-85.50\n"}
                            {"2026-12-03,Refund,45.00"}
                        </pre>
                    </div>

                    <ul className="mt-4 space-y-2 text-xs leading-5 text-slate-600">
                        <li>• Date format: YYYY-MM-DD</li>
                        <li>• Encoding: UTF-8</li>
                        <li>• Positive amounts: incoming money</li>
                        <li>• Negative amounts: outgoing money</li>
                        <li>• Maximum 5,000 transactions per file</li>
                        <li>
                            • Refunds and transfers are identified
                            separately during transaction review.
                        </li>
                    </ul>

                    <button
                        type="button"
                        onClick={downloadSampleCsv}
                        disabled={isLoading}
                        className="mt-4 inline-flex rounded-lg border border-emerald-200 bg-white px-4 py-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                    >
                        ↓ Download sample CSV
                    </button>
                </div>

                {error && (
                    <div
                        role="alert"
                        className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
                    >
                        {error}
                    </div>
                )}

                {isLoading && (
                    <div
                        role="status"
                        className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-800"
                    >
                        Processing your bank statement.
                        Transactions are being extracted and categorized.
                    </div>
                )}

                <button
                    type="submit"
                    disabled={
                        !selectedAccount ||
                        !selectedFile ||
                        isLoading
                    }
                    className={`flex w-full items-center justify-center gap-2 ${PRIMARY_BUTTON}`}
                >
                    {isLoading && (
                        <span
                            aria-hidden="true"
                            className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"
                        />
                    )}

                    {isLoading
                        ? "Extracting and categorizing..."
                        : "Extract transactions"}
                </button>

                <p className="text-center text-xs leading-5 text-slate-500">
                    No transactions will be saved until you review
                    and confirm the import.
                    Original statement files are not permanently stored.
                </p>
            </form>
        </>
    );
}