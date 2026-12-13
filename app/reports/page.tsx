import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Prisma, TransactionType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/require-user";

type ReportsPageProps = {
    searchParams: Promise<{
        period?: string | string[];
    }>;
};

type MonthlyReport = {
    month: string;
    label: string;
    income: Prisma.Decimal;
    grossExpenses: Prisma.Decimal;
    refunds: Prisma.Decimal;
    netExpenses: Prisma.Decimal;
    net: Prisma.Decimal;
};

type CategoryTotals = {
    grossExpenses: Prisma.Decimal;
    refunds: Prisma.Decimal;
};

const PERIOD_OPTIONS = [3, 6, 12, 24] as const;

function formatMoney(
    amount: number | string | Prisma.Decimal,
) {
    return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
    }).format(Number(amount));
}

function monthKey(date: Date) {
    return date.toISOString().slice(0, 7);
}

function monthLabel(date: Date) {
    return new Intl.DateTimeFormat("en-US", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
    }).format(date);
}

function getPeriod(
    value: string | string[] | undefined,
) {
    const parsed =
        typeof value === "string"
            ? Number(value)
            : 12;

    return PERIOD_OPTIONS.some(
        (option) => option === parsed,
    )
        ? parsed
        : 12;
}

async function ReportsContent({
                                  searchParams,
                              }: ReportsPageProps) {
    // Required by Next.js 16 before accessing
    // request-specific data.
    await connection();

    const userId = await requireUser();

    const params = await searchParams;
    const period = getPeriod(params.period);

    const now = new Date();

    const currentMonthStart = new Date(
        Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth(),
            1,
        ),
    );

    const firstMonthStart = new Date(
        Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth() - (period - 1),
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

    // Fetch income, expenses, and refunds.
    // Transfers are excluded from financial reports.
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
                category: true,
            },
            orderBy: {
                date: "asc",
            },
        });

    // Build all months, including months
    // without recorded transactions.
    const reports: MonthlyReport[] = [];

    for (
        let offset = period - 1;
        offset >= 0;
        offset--
    ) {
        const date = new Date(
            Date.UTC(
                currentMonthStart.getUTCFullYear(),
                currentMonthStart.getUTCMonth() -
                offset,
                1,
            ),
        );

        reports.push({
            month: monthKey(date),
            label: monthLabel(date),
            income: new Prisma.Decimal(0),
            grossExpenses: new Prisma.Decimal(0),
            refunds: new Prisma.Decimal(0),
            netExpenses: new Prisma.Decimal(0),
            net: new Prisma.Decimal(0),
        });
    }

    const reportByMonth = new Map(
        reports.map((report) => [
            report.month,
            report,
        ]),
    );

    const categoryTotals =
        new Map<string, CategoryTotals>();

    // Aggregate transactions by month and category.
    for (const transaction of transactions) {
        const month = monthKey(transaction.date);
        const report = reportByMonth.get(month);

        if (!report) {
            continue;
        }

        const amount = new Prisma.Decimal(
            transaction.amount,
        );

        // Refunds must not be treated as
        // ordinary income.
        if (
            transaction.type ===
            TransactionType.INCOME
        ) {
            report.income =
                report.income.plus(amount);

            continue;
        }

        if (
            transaction.type !==
            TransactionType.EXPENSE &&
            transaction.type !==
            TransactionType.REFUND
        ) {
            continue;
        }

        const category =
            transaction.category.trim() ||
            "Uncategorized";

        const existing =
            categoryTotals.get(category) ?? {
                grossExpenses: new Prisma.Decimal(0),
                refunds: new Prisma.Decimal(0),
            };

        if (
            transaction.type ===
            TransactionType.EXPENSE
        ) {
            report.grossExpenses =
                report.grossExpenses.plus(amount);

            existing.grossExpenses =
                existing.grossExpenses.plus(amount);
        }

        if (
            transaction.type ===
            TransactionType.REFUND
        ) {
            report.refunds =
                report.refunds.plus(amount);

            existing.refunds =
                existing.refunds.plus(amount);
        }

        categoryTotals.set(category, existing);
    }

    // Calculate net expenses and actual cash flow
    // for each month.
    for (const report of reports) {
        report.netExpenses =
            report.grossExpenses.minus(
                report.refunds,
            );

        report.net = report.income.minus(
            report.netExpenses,
        );
    }

    // REPORTING PERIOD TOTALS
    const totalIncome = reports.reduce(
        (sum, report) => sum.plus(report.income),
        new Prisma.Decimal(0),
    );

    const totalGrossExpenses = reports.reduce(
        (sum, report) =>
            sum.plus(report.grossExpenses),
        new Prisma.Decimal(0),
    );

    const totalRefunds = reports.reduce(
        (sum, report) => sum.plus(report.refunds),
        new Prisma.Decimal(0),
    );

    const totalNetExpenses =
        totalGrossExpenses.minus(totalRefunds);

    const netCashFlow =
        totalIncome.minus(totalNetExpenses);

    const averageMonthlyExpenses =
        totalNetExpenses.dividedBy(period);

    // Chart values are non-negative because
    // income, gross expenses, and refunds
    // are displayed as separate series.
    const maxMonthlyValue = Math.max(
        1,
        ...reports.flatMap((report) => [
            report.income.toNumber(),
            report.grossExpenses.toNumber(),
            report.refunds.toNumber(),
        ]),
    );

    // Calculate refund-adjusted category spending.
    const categories = Array.from(
        categoryTotals.entries(),
    )
        .map(([name, totals]) => ({
            name,
            grossExpenses: totals.grossExpenses,
            refunds: totals.refunds,
            netSpending:
                totals.grossExpenses.minus(
                    totals.refunds,
                ),
        }))
        .sort((first, second) =>
            second.netSpending.comparedTo(
                first.netSpending,
            ),
        );

    // Percentage bars use positive net spending.
    // Negative categories remain included
    // in the actual financial totals.
    const positiveNetSpending = categories.reduce(
        (sum, category) =>
            category.netSpending.gt(0)
                ? sum.plus(category.netSpending)
                : sum,
        new Prisma.Decimal(0),
    );

    const topCategories = categories
        .filter((category) =>
            category.netSpending.gt(0),
        )
        .slice(0, 5)
        .map((category) => ({
            ...category,
            percentage: positiveNetSpending.gt(0)
                ? category.netSpending
                    .dividedBy(positiveNetSpending)
                    .times(100)
                    .toNumber()
                : 0,
        }));

    const negativeCategories = categories.filter(
        (category) => category.netSpending.lt(0),
    );

    const negativeMonthCount = reports.filter(
        (report) => report.netExpenses.lt(0),
    ).length;

    const summaryCards = [
        {
            label: "Recorded income",
            amount: totalIncome,
            color: "text-emerald-700",
            description: `Last ${period} months`,
        },
        {
            label: "Gross expenses",
            amount: totalGrossExpenses,
            color: "text-rose-600",
            description: "Expenses before refunds",
        },
        {
            label: "Refunds",
            amount: totalRefunds,
            color: "text-sky-700",
            description: "Returned spending",
        },
        {
            label: "Net expenses",
            amount: totalNetExpenses,
            color: totalNetExpenses.lt(0)
                ? "text-sky-700"
                : "text-slate-900",
            description: "Gross expenses minus refunds",
        },
        {
            label: "Net cash flow",
            amount: netCashFlow,
            color: netCashFlow.gte(0)
                ? "text-emerald-700"
                : "text-rose-600",
            description: "Income minus net expenses",
        },
        {
            label: "Average monthly net expenses",
            amount: averageMonthlyExpenses,
            color: averageMonthlyExpenses.lt(0)
                ? "text-sky-700"
                : "text-slate-900",
            description: `Average across ${period} months`,
        },
    ];

    return (
        <>
            {/* REPORTING PERIOD AND FILTERS */}
            <div className="mt-8 flex flex-wrap items-end justify-between gap-5">
                <div>
                    <p className="text-sm font-medium text-slate-500">
                        Reporting period
                    </p>

                    <h2 className="mt-1 text-2xl font-bold">
                        Last {period} months
                    </h2>

                    <p className="mt-2 text-sm text-slate-500">
                        {reports[0].label} –{" "}
                        {reports[reports.length - 1].label}
                    </p>

                    <p className="mt-1 text-xs text-slate-500">
                        Reporting currency: USD
                    </p>
                </div>

                <div className="flex flex-wrap gap-3">
                    <a
                        href={`/reports/export?period=${period}`}
                        download
                        className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700"
                    >
                        ↓ Export CSV
                    </a>

                    <Link
                        href="/analytics"
                        className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                        View monthly analytics →
                    </Link>
                </div>
            </div>

            {/* PERIOD FILTER BUTTONS */}
            <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm font-semibold text-slate-700">
                    Select reporting period
                </p>

                <div className="mt-4 flex flex-wrap gap-3">
                    {PERIOD_OPTIONS.map((option) => {
                        const isActive =
                            period === option;

                        return (
                            <Link
                                key={option}
                                href={`/reports?period=${option}`}
                                aria-current={
                                    isActive
                                        ? "page"
                                        : undefined
                                }
                                className={`rounded-xl px-5 py-2.5 text-sm font-semibold transition ${
                                    isActive
                                        ? "bg-emerald-600 text-white shadow-sm"
                                        : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                                }`}
                            >
                                {option} months
                            </Link>
                        );
                    })}
                </div>

                <p className="mt-4 text-xs leading-5 text-slate-500">
                    All figures, charts, and category
                    totals reflect the selected
                    reporting period. The current
                    calendar month is included and
                    may be incomplete.
                </p>
            </div>

            {/* SUMMARY CARDS */}
            <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {summaryCards.map((card) => (
                    <div
                        key={card.label}
                        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
                    >
                        <p className="text-sm font-medium text-slate-500">
                            {card.label}
                        </p>

                        <p
                            className={`mt-3 text-2xl font-bold ${card.color}`}
                        >
                            {formatMoney(card.amount)}
                        </p>

                        <p className="mt-2 text-xs text-slate-500">
                            {card.description}
                        </p>
                    </div>
                ))}
            </div>

            {/* CASH FLOW SUMMARY */}
            <section className="mt-6 rounded-2xl bg-slate-900 p-6 text-white shadow-sm sm:p-8">
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                        <p className="text-sm text-slate-300">
                            Net cash flow
                        </p>

                        <p
                            className={`mt-3 text-3xl font-bold ${
                                netCashFlow.gte(0)
                                    ? "text-emerald-300"
                                    : "text-rose-300"
                            }`}
                        >
                            {formatMoney(netCashFlow)}
                        </p>

                        <p className="mt-2 text-xs text-slate-400">
                            Across the selected {period} months
                        </p>
                    </div>

                    <span className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-slate-300">
                        Recorded transactions
                    </span>
                </div>

                <div className="mt-6 grid gap-5 border-t border-white/10 pt-6 sm:grid-cols-3">
                    <div>
                        <p className="text-sm text-slate-300">
                            Income
                        </p>

                        <p className="mt-2 text-xl font-semibold text-emerald-300">
                            +{formatMoney(totalIncome)}
                        </p>
                    </div>

                    <div>
                        <p className="text-sm text-slate-300">
                            Gross expenses
                        </p>

                        <p className="mt-2 text-xl font-semibold text-rose-300">
                            -{formatMoney(totalGrossExpenses)}
                        </p>
                    </div>

                    <div>
                        <p className="text-sm text-slate-300">
                            Refunds
                        </p>

                        <p className="mt-2 text-xl font-semibold text-sky-300">
                            +{formatMoney(totalRefunds)}
                        </p>
                    </div>
                </div>

                <p className="mt-5 text-xs leading-5 text-slate-400">
                    Net cash flow equals recorded income
                    minus gross expenses plus refunds.
                    Transfers are excluded. Net cash
                    flow is not the same as total
                    savings or total account balances.
                </p>
            </section>

            {/* MONTHLY COMPARISON CHART */}
            <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
                <div>
                    <h3 className="text-xl font-bold">
                        Income, Expenses and Refunds
                    </h3>

                    <p className="mt-2 text-sm text-slate-500">
                        Compare your monthly financial
                        activity over the last {period} months.
                    </p>
                </div>

                {/* CHART LEGEND */}
                <div className="mt-5 flex flex-wrap gap-5 text-sm">
                    <div className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded bg-emerald-500" />

                        <span className="text-slate-600">
                            Income
                        </span>
                    </div>

                    <div className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded bg-rose-500" />

                        <span className="text-slate-600">
                            Gross expenses
                        </span>
                    </div>

                    <div className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded bg-sky-500" />

                        <span className="text-slate-600">
                            Refunds
                        </span>
                    </div>
                </div>

                {/* MONTHLY BAR CHART */}
                <div className="mt-8 overflow-x-auto">
                    <div
                        style={{
                            minWidth:
                                period === 24
                                    ? "1440px"
                                    : period === 12
                                        ? "840px"
                                        : period === 6
                                            ? "480px"
                                            : "100%",
                        }}
                    >
                        <div className="flex h-64 items-end gap-3 border-b border-slate-200 pb-2">
                            {reports.map((report) => {
                                const chartBars = [
                                    {
                                        label: "Income",
                                        amount: report.income,
                                        color: "bg-emerald-500",
                                    },
                                    {
                                        label: "Gross expenses",
                                        amount:
                                        report.grossExpenses,
                                        color: "bg-rose-500",
                                    },
                                    {
                                        label: "Refunds",
                                        amount: report.refunds,
                                        color: "bg-sky-500",
                                    },
                                ];

                                return (
                                    <div
                                        key={report.month}
                                        className="flex h-full min-w-0 flex-1 items-end justify-center gap-1"
                                    >
                                        {chartBars.map((bar) => (
                                            <div
                                                key={bar.label}
                                                title={`${report.label} ${bar.label}: ${formatMoney(
                                                    bar.amount,
                                                )}`}
                                                className={`w-1/3 rounded-t-md ${bar.color}`}
                                                style={{
                                                    height: `${
                                                        (bar.amount.toNumber() /
                                                            maxMonthlyValue) *
                                                        100
                                                    }%`,
                                                    minHeight:
                                                        bar.amount.gt(0)
                                                            ? "3px"
                                                            : "0px",
                                                }}
                                            />
                                        ))}
                                    </div>
                                );
                            })}
                        </div>

                        {/* CHART MONTH LABELS */}
                        <div className="mt-3 flex gap-3">
                            {reports.map((report) => (
                                <div
                                    key={report.month}
                                    className="min-w-0 flex-1 text-center text-xs text-slate-500"
                                >
                                    <span className="block">
                                        {report.label.split(" ")[0]}
                                    </span>

                                    <span className="mt-1 block text-[10px] text-slate-400">
                                        {report.month.slice(0, 4)}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>

                <p className="mt-5 text-xs leading-5 text-slate-500">
                    Bar heights are relative to the
                    largest monthly income, gross
                    expense, or refund amount.
                    Hover over a bar to see its value.
                    Refunds are displayed separately
                    from income and expenses.
                </p>
            </section>

            {/* MONTHLY BREAKDOWN */}
            <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
                <h3 className="text-xl font-bold">
                    Monthly breakdown
                </h3>

                <p className="mt-2 text-sm text-slate-500">
                    A detailed view of recorded income,
                    gross expenses, refunds, net expenses,
                    and net cash flow for each month.
                </p>

                <div className="mt-6 overflow-x-auto">
                    <table className="w-full min-w-[850px] text-left text-sm">
                        <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                            <th className="pb-4 pr-4 font-semibold">
                                Month
                            </th>

                            <th className="pb-4 px-3 text-right font-semibold">
                                Income
                            </th>

                            <th className="pb-4 px-3 text-right font-semibold">
                                Gross expenses
                            </th>

                            <th className="pb-4 px-3 text-right font-semibold">
                                Refunds
                            </th>

                            <th className="pb-4 px-3 text-right font-semibold">
                                Net expenses
                            </th>

                            <th className="pb-4 pl-3 text-right font-semibold">
                                Net cash flow
                            </th>
                        </tr>
                        </thead>

                        <tbody>
                        {[...reports]
                            .reverse()
                            .map((report) => (
                                <tr
                                    key={report.month}
                                    className="border-b border-slate-100 last:border-0"
                                >
                                    <td className="whitespace-nowrap py-4 pr-4 font-medium">
                                        <Link
                                            href={`/analytics?month=${report.month}`}
                                            className="hover:text-emerald-700"
                                        >
                                            {report.label}
                                        </Link>
                                    </td>

                                    <td className="whitespace-nowrap px-3 py-4 text-right text-emerald-700">
                                        {formatMoney(
                                            report.income,
                                        )}
                                    </td>

                                    <td className="whitespace-nowrap px-3 py-4 text-right text-rose-600">
                                        {formatMoney(
                                            report.grossExpenses,
                                        )}
                                    </td>

                                    <td className="whitespace-nowrap px-3 py-4 text-right text-sky-700">
                                        {formatMoney(
                                            report.refunds,
                                        )}
                                    </td>

                                    <td
                                        className={`whitespace-nowrap px-3 py-4 text-right font-medium ${
                                            report.netExpenses.lt(0)
                                                ? "text-sky-700"
                                                : "text-slate-900"
                                        }`}
                                    >
                                        {formatMoney(
                                            report.netExpenses,
                                        )}
                                    </td>

                                    <td
                                        className={`whitespace-nowrap py-4 pl-3 text-right font-semibold ${
                                            report.net.gte(0)
                                                ? "text-emerald-700"
                                                : "text-rose-600"
                                        }`}
                                    >
                                        {formatMoney(
                                            report.net,
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>

                        {/* REPORT TOTALS */}
                        <tfoot>
                        <tr className="border-t-2 border-slate-200 bg-slate-50">
                            <td className="py-4 pl-3 pr-4 font-bold">
                                Total
                            </td>

                            <td className="whitespace-nowrap px-3 py-4 text-right font-bold text-emerald-700">
                                {formatMoney(totalIncome)}
                            </td>

                            <td className="whitespace-nowrap px-3 py-4 text-right font-bold text-rose-600">
                                {formatMoney(
                                    totalGrossExpenses,
                                )}
                            </td>

                            <td className="whitespace-nowrap px-3 py-4 text-right font-bold text-sky-700">
                                {formatMoney(totalRefunds)}
                            </td>

                            <td
                                className={`whitespace-nowrap px-3 py-4 text-right font-bold ${
                                    totalNetExpenses.lt(0)
                                        ? "text-sky-700"
                                        : "text-slate-900"
                                }`}
                            >
                                {formatMoney(
                                    totalNetExpenses,
                                )}
                            </td>

                            <td
                                className={`whitespace-nowrap py-4 pl-3 pr-2 text-right font-bold ${
                                    netCashFlow.gte(0)
                                        ? "text-emerald-700"
                                        : "text-rose-600"
                                }`}
                            >
                                {formatMoney(netCashFlow)}
                            </td>
                        </tr>
                        </tfoot>
                    </table>
                </div>

                <p className="mt-4 text-xs text-slate-500">
                    Select a month to view its detailed
                    spending analytics.
                </p>

                {negativeMonthCount > 0 && (
                    <p className="mt-4 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-700">
                        {negativeMonthCount}{" "}
                        {negativeMonthCount === 1
                            ? "month has"
                            : "months have"}{" "}
                        negative net expenses because
                        refunds exceeded gross expenses.
                    </p>
                )}
            </section>

            {/* TOP SPENDING CATEGORIES */}
            <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
                <h3 className="text-xl font-bold">
                    Top spending categories
                </h3>

                <p className="mt-2 text-sm text-slate-500">
                    Your five largest categories by
                    positive net spending over the
                    last {period} months.
                </p>

                {topCategories.length === 0 ? (
                    <p className="mt-6 rounded-xl bg-slate-50 p-6 text-sm text-slate-500">
                        {categories.length === 0
                            ? "No expense or refund transactions found for this period."
                            : "No categories have positive net spending for this period."}
                    </p>
                ) : (
                    <div className="mt-7 space-y-6">
                        {topCategories.map((category) => (
                            <div
                                key={category.name}
                                className="rounded-xl border border-slate-100 p-5"
                            >
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div>
                                        <p className="font-semibold">
                                            {category.name}
                                        </p>

                                        <p className="mt-1 text-xs text-slate-500">
                                            {category.percentage.toFixed(
                                                1,
                                            )}
                                            % of positive net spending
                                        </p>
                                    </div>

                                    <div className="text-right">
                                        <p className="text-lg font-bold">
                                            {formatMoney(
                                                category.netSpending,
                                            )}
                                        </p>

                                        <p className="mt-1 text-xs text-slate-500">
                                            Net spending
                                        </p>
                                    </div>
                                </div>

                                {/* CATEGORY BREAKDOWN */}
                                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                                    <div className="rounded-xl bg-slate-50 p-3">
                                        <p className="text-xs text-slate-500">
                                            Gross expenses
                                        </p>

                                        <p className="mt-2 font-bold text-rose-600">
                                            {formatMoney(
                                                category.grossExpenses,
                                            )}
                                        </p>
                                    </div>

                                    <div className="rounded-xl bg-sky-50 p-3">
                                        <p className="text-xs text-sky-700">
                                            Refunds
                                        </p>

                                        <p className="mt-2 font-bold text-sky-700">
                                            {formatMoney(
                                                category.refunds,
                                            )}
                                        </p>
                                    </div>

                                    <div className="rounded-xl bg-slate-50 p-3">
                                        <p className="text-xs text-slate-500">
                                            Net spending
                                        </p>

                                        <p className="mt-2 font-bold">
                                            {formatMoney(
                                                category.netSpending,
                                            )}
                                        </p>
                                    </div>
                                </div>

                                {/* CATEGORY PERCENTAGE BAR */}
                                <div className="mt-4 h-3 overflow-hidden rounded-full bg-slate-100">
                                    <div
                                        className="h-full rounded-full bg-emerald-500"
                                        style={{
                                            width: `${Math.min(
                                                Math.max(
                                                    category.percentage,
                                                    0,
                                                ),
                                                100,
                                            )}%`,
                                        }}
                                    />
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                {categories.length > 0 && (
                    <p className="mt-5 text-xs leading-5 text-slate-500">
                        Category percentages are calculated
                        using all categories with positive
                        net spending, not just the five
                        displayed categories. Zero and
                        negative categories are excluded
                        from these percentage bars but
                        remain included in financial totals.
                    </p>
                )}
            </section>

            {/* CATEGORIES WITH NEGATIVE NET SPENDING */}
            {negativeCategories.length > 0 && (
                <section className="mt-8 rounded-2xl border border-sky-200 bg-white p-6 shadow-sm sm:p-8">
                    <h3 className="text-xl font-bold">
                        Categories with excess refunds
                    </h3>

                    <p className="mt-2 text-sm leading-6 text-slate-500">
                        These categories received more
                        refunds than recorded expenses
                        during the selected period.
                        Their negative net spending
                        remains included in report totals.
                    </p>

                    <div className="mt-6 space-y-4">
                        {negativeCategories.map(
                            (category) => (
                                <div
                                    key={category.name}
                                    className="rounded-xl border border-sky-100 bg-sky-50 p-4"
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <p className="font-semibold">
                                            {category.name}
                                        </p>

                                        <p className="font-bold text-sky-700">
                                            {formatMoney(
                                                category.netSpending,
                                            )}
                                        </p>
                                    </div>

                                    <div className="mt-3 flex flex-wrap gap-5 text-xs text-slate-600">
                                        <p>
                                            Gross expenses:{" "}
                                            {formatMoney(
                                                category.grossExpenses,
                                            )}
                                        </p>

                                        <p>
                                            Refunds:{" "}
                                            {formatMoney(
                                                category.refunds,
                                            )}
                                        </p>
                                    </div>
                                </div>
                            ),
                        )}
                    </div>
                </section>
            )}

            {/* REPORT NOTES */}
            <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 text-sm leading-6 text-slate-500 shadow-sm">
                <h3 className="mb-3 font-semibold text-slate-700">
                    How financial reports are calculated
                </h3>

                <div className="space-y-3">
                    <p>
                        Reports include recorded USD
                        income, expense, and refund
                        transactions from the last{" "}
                        {period} calendar months,
                        including the current month.
                    </p>

                    <p>
                        Gross expenses represent spending
                        before refunds. Net expenses
                        equal gross expenses minus
                        refunds.
                    </p>

                    <p>
                        Net cash flow equals recorded
                        income minus net expenses.
                        Planned income from onboarding
                        is not included in actual
                        cash flow.
                    </p>

                    <p>
                        Refunds reduce spending in their
                        corresponding categories and
                        are not counted as ordinary income.
                    </p>

                    <p>
                        Transfers are excluded to avoid
                        counting internal movements
                        between accounts as income
                        or spending.
                    </p>

                    <p>
                        Average monthly net expenses
                        are calculated across all{" "}
                        {period} selected months,
                        including months without
                        transactions and the current
                        potentially incomplete month.
                    </p>

                    <p>
                        Transactions in other currencies
                        are not converted or combined
                        with USD report totals.
                    </p>
                </div>
            </section>
        </>
    );
}

export default function ReportsPage({
                                        searchParams,
                                    }: ReportsPageProps) {
    return (
        <main className="min-h-screen bg-[#f7f8fa] px-5 py-10 text-slate-900">
            <div className="mx-auto max-w-6xl">
                <Link
                    href="/dashboard"
                    className="text-sm font-semibold text-emerald-700 hover:text-emerald-800"
                >
                    ← Back to dashboard
                </Link>

                <div className="mt-6">
                    <h1 className="text-3xl font-bold tracking-tight">
                        Financial Reports
                    </h1>

                    <p className="mt-2 text-sm text-slate-500">
                        Explore your financial trends,
                        compare income, expenses, and
                        refunds, and understand where
                        your money goes.
                    </p>
                </div>

                <Suspense
                    fallback={
                        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
                            Loading financial reports...
                        </div>
                    }
                >
                    <ReportsContent
                        searchParams={searchParams}
                    />
                </Suspense>
            </div>
        </main>
    );
}