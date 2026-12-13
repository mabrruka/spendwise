import {
    NextRequest,
    NextResponse,
    connection,
} from "next/server";
import { Prisma, TransactionType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/require-user";

const ALLOWED_PERIODS = [3, 6, 12, 24];

type MonthlyTotals = {
    income: Prisma.Decimal;
    grossExpenses: Prisma.Decimal;
    refunds: Prisma.Decimal;
};

function monthKey(date: Date) {
    return date.toISOString().slice(0, 7);
}

function csvCell(value: string | number) {
    const text = String(value);

    // Allow valid numeric values, including
    // negative financial amounts.
    const isNumeric =
        /^-?\d+(\.\d+)?$/.test(text);

    // Protect spreadsheet applications
    // from CSV formula injection.
    const safeText =
        !isNumeric &&
        /^[\s]*[=+\-@\t\r\n]/.test(text)
            ? `'${text}`
            : text;

    return `"${safeText.replaceAll('"', '""')}"`;
}

export async function GET(request: NextRequest) {
    await connection();

    // Require authentication.
    const userId = await requireUser();

    // Read the reporting period from the URL.
    const requestedPeriod = Number(
        request.nextUrl.searchParams.get("period") ??
        "12",
    );

    const period = ALLOWED_PERIODS.includes(
        requestedPeriod,
    )
        ? requestedPeriod
        : 12;

    // Calculate the reporting date range.
    const now = new Date();

    const firstMonthStart = new Date(
        Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth() - period + 1,
            1,
        ),
    );

    const nextMonthStart = new Date(
        Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth() + 1,
            1,
        ),
    );

    // Retrieve only this user's recorded
    // income, expenses, and refunds.
    // Transfers are intentionally excluded.
    // Only USD transactions are included.
    const transactions =
        await prisma.transaction.findMany({
            where: {
                userId,
                type: {
                    in: [
                        TransactionType.INCOME,
                        TransactionType.EXPENSE,
                        TransactionType.REFUND,
                    ],
                },
                date: {
                    gte: firstMonthStart,
                    lt: nextMonthStart,
                },
                account: {
                    currency: "USD",
                },
            },
            select: {
                date: true,
                type: true,
                amount: true,
            },
            orderBy: {
                date: "asc",
            },
        });

    // Initialize every month, including
    // months without transactions.
    const monthlyData =
        new Map<string, MonthlyTotals>();

    for (
        let offset = period - 1;
        offset >= 0;
        offset--
    ) {
        const date = new Date(
            Date.UTC(
                now.getUTCFullYear(),
                now.getUTCMonth() - offset,
                1,
            ),
        );

        monthlyData.set(monthKey(date), {
            income: new Prisma.Decimal(0),
            grossExpenses: new Prisma.Decimal(0),
            refunds: new Prisma.Decimal(0),
        });
    }

    // Aggregate monthly financial amounts.
    for (const transaction of transactions) {
        const month = monthKey(transaction.date);
        const row = monthlyData.get(month);

        if (!row) {
            continue;
        }

        const amount = new Prisma.Decimal(
            transaction.amount,
        );

        if (
            transaction.type ===
            TransactionType.INCOME
        ) {
            row.income = row.income.plus(amount);
        } else if (
            transaction.type ===
            TransactionType.EXPENSE
        ) {
            row.grossExpenses =
                row.grossExpenses.plus(amount);
        } else if (
            transaction.type ===
            TransactionType.REFUND
        ) {
            row.refunds =
                row.refunds.plus(amount);
        }
    }

    // Prepare CSV header and monthly rows.
    const rows = [
        [
            "Month",
            "Income (USD)",
            "Gross Expenses (USD)",
            "Refunds (USD)",
            "Net Expenses (USD)",
            "Net Cash Flow (USD)",
        ],

        ...Array.from(monthlyData.entries()).map(
            ([month, values]) => {
                // Refunds reduce expenses rather
                // than increase ordinary income.
                const netExpenses =
                    values.grossExpenses.minus(
                        values.refunds,
                    );

                // Net cash flow is based on
                // actual recorded transactions.
                const netCashFlow =
                    values.income.minus(
                        netExpenses,
                    );

                return [
                    month,
                    values.income.toFixed(2),
                    values.grossExpenses.toFixed(2),
                    values.refunds.toFixed(2),
                    netExpenses.toFixed(2),
                    netCashFlow.toFixed(2),
                ];
            },
        ),
    ];

    // Convert rows into CSV text.
    const csv = rows
        .map((row) =>
            row.map(csvCell).join(","),
        )
        .join("\r\n");

    const filename =
        `spendwise-report-${period}-months.csv`;

    // Include a UTF-8 BOM for spreadsheet
    // application compatibility.
    return new NextResponse("\uFEFF" + csv, {
        status: 200,
        headers: {
            "Content-Type":
                "text/csv; charset=utf-8",

            "Content-Disposition":
                `attachment; filename="${filename}"`,

            "Cache-Control":
                "private, no-store",

            "X-Content-Type-Options":
                "nosniff",
        },
    });
}