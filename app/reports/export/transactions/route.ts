import {
    NextRequest,
    NextResponse,
    connection,
} from "next/server";
import { TransactionType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/require-user";

const ALLOWED_PERIODS = [3, 6, 12, 24];

function csvCell(
    value: string | number | null | undefined,
) {
    const text = String(value ?? "");

    // Prevent spreadsheet formula injection,
    // including formulas preceded by whitespace.
    const safeText =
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
                title: true,
                type: true,
                category: true,
                amount: true,
                description: true,
                account: {
                    select: {
                        name: true,
                    },
                },
            },
            orderBy: [
                {
                    date: "desc",
                },
                {
                    createdAt: "desc",
                },
            ],
        });

    // Prepare the CSV header and transaction rows.
    // Amounts remain positive, while the Type
    // column identifies income, expenses, and refunds.
    const rows = [
        [
            "Date",
            "Title",
            "Type",
            "Category",
            "Account",
            "Amount (USD)",
            "Description",
        ],

        ...transactions.map((transaction) => [
            transaction.date
                .toISOString()
                .slice(0, 10),

            transaction.title,

            transaction.type,

            transaction.category,

            transaction.account.name,

            transaction.amount.toFixed(2),

            transaction.description ?? "",
        ]),
    ];

    // Convert rows into CSV text.
    const csv = rows
        .map((row) =>
            row.map(csvCell).join(","),
        )
        .join("\r\n");

    const filename =
        `spendwise-transactions-${period}-months.csv`;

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