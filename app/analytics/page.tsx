import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Prisma, TransactionType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/require-user";

type AnalyticsPageProps = {
    searchParams: Promise<{
        month?: string | string[];
    }>;
};

type AnalyticsContentProps = {
    searchParams: AnalyticsPageProps["searchParams"];
};

type CategoryTotals = {
    grossExpenses: Prisma.Decimal;
    refunds: Prisma.Decimal;
    expenseCount: number;
    refundCount: number;
};

function formatMoney(
    amount: number | string | Prisma.Decimal,
) {
    return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
    }).format(Number(amount));
}

function getMonthStart(month: string) {
    const match = /^(\d{4})-(\d{2})$/.exec(month);

    if (!match) {
        return null;
    }

    const year = Number(match[1]);
    const monthNumber = Number(match[2]);

    if (
        year < 2000 ||
        year > 2100 ||
        monthNumber < 1 ||
        monthNumber > 12
    ) {
        return null;
    }

    return new Date(
        Date.UTC(year, monthNumber - 1, 1),
    );
}

function getNextMonth(start: Date) {
    return new Date(
        Date.UTC(
            start.getUTCFullYear(),
            start.getUTCMonth() + 1,
            1,
        ),
    );
}

function formatMonth(start: Date) {
    return new Intl.DateTimeFormat("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
    }).format(start);
}

async function AnalyticsContent({
                                    searchParams,
                                }: AnalyticsContentProps) {
    // Wait for the incoming request before accessing
    // authentication or calculating the current date.
    await connection();

    const userId = await requireUser();
    const params = await searchParams;

    const currentMonth = new Date()
        .toISOString()
        .slice(0, 7);

    const requestedMonth =
        typeof params.month === "string"
            ? params.month
            : currentMonth;

    const monthStart =
        getMonthStart(requestedMonth) ??
        getMonthStart(currentMonth)!;

    const nextMonth = getNextMonth(monthStart);

    // Fetch recorded income, expenses, and refunds.
    // Transfers are excluded from financial analytics.
    // Different currencies must not be combined.
    const transactions =
        await prisma.transaction.findMany({
            where: {
                userId,
                date: {
                    gte: monthStart,
                    lt: nextMonth,
                },
                type: {
                    in: [
                        TransactionType.INCOME,
                        TransactionType.EXPENSE,
                        TransactionType.REFUND,
                    ],
                },
                account: {
                    currency: "USD",
                },
            },
            select: {
                id: true,
                amount: true,
                type: true,
                category: true,
            },
        });

    // Use Decimal for financial calculations.
    let totalIncome = new Prisma.Decimal(0);
    let grossExpenses = new Prisma.Decimal(0);
    let totalRefunds = new Prisma.Decimal(0);

    let incomeCount = 0;
    let expenseCount = 0;
    let refundCount = 0;

    const categoryTotals =
        new Map<string, CategoryTotals>();

    for (const transaction of transactions) {
        const amount = new Prisma.Decimal(
            transaction.amount,
        );

        // Ordinary income is recorded separately
        // from refunds.
        if (
            transaction.type ===
            TransactionType.INCOME
        ) {
            totalIncome = totalIncome.plus(amount);
            incomeCount += 1;
            continue;
        }

        // Only expenses and refunds contribute
        // to category spending.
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
                expenseCount: 0,
                refundCount: 0,
            };

        if (
            transaction.type ===
            TransactionType.EXPENSE
        ) {
            grossExpenses =
                grossExpenses.plus(amount);

            expenseCount += 1;

            existing.grossExpenses =
                existing.grossExpenses.plus(amount);

            existing.expenseCount += 1;
        }

        if (
            transaction.type ===
            TransactionType.REFUND
        ) {
            totalRefunds =
                totalRefunds.plus(amount);

            refundCount += 1;

            existing.refunds =
                existing.refunds.plus(amount);

            existing.refundCount += 1;
        }

        categoryTotals.set(category, existing);
    }

    // Refunds reduce expenses rather than
    // increase ordinary income.
    const netExpenses =
        grossExpenses.minus(totalRefunds);

    // Net cash flow is based on recorded transactions,
    // not the planned income entered during onboarding.
    const netCashFlow =
        totalIncome.minus(netExpenses);

    // Calculate net spending for every category.
    const categoryDetails = Array.from(
        categoryTotals.entries(),
    ).map(([name, details]) => ({
        name,
        grossExpenses: details.grossExpenses,
        refunds: details.refunds,
        netSpending: details.grossExpenses.minus(
            details.refunds,
        ),
        expenseCount: details.expenseCount,
        refundCount: details.refundCount,
    }));

    // Use positive net category spending as the
    // denominator for spending distribution.
    // This avoids misleading negative percentages
    // when refunds exceed expenses in a category.
    const positiveNetSpending =
        categoryDetails.reduce(
            (sum, category) =>
                category.netSpending.gt(0)
                    ? sum.plus(category.netSpending)
                    : sum,
            new Prisma.Decimal(0),
        );

    const categories = categoryDetails
        .map((category) => ({
            ...category,
            percentage:
                positiveNetSpending.gt(0) &&
                category.netSpending.gt(0)
                    ? category.netSpending
                        .dividedBy(
                            positiveNetSpending,
                        )
                        .times(100)
                        .toNumber()
                    : 0,
        }))
        .sort((first, second) =>
            second.netSpending.comparedTo(
                first.netSpending,
            ),
        );

    const negativeCategoryCount =
        categories.filter((category) =>
            category.netSpending.lt(0),
        ).length;

    const previousMonth = new Date(
        Date.UTC(
            monthStart.getUTCFullYear(),
            monthStart.getUTCMonth() - 1,
            1,
        ),
    )
        .toISOString()
        .slice(0, 7);

    const followingMonth = nextMonth
        .toISOString()
        .slice(0, 7);

    return (
        <>
            {/* REPORTING PERIOD */}
            <div className="mt-8 flex flex-wrap items-end justify-between gap-4">
                <div>
                    <p className="text-sm font-medium text-slate-500">
                        Reporting period
                    </p>

                    <h2 className="mt-1 text-2xl font-bold">
                        {formatMonth(monthStart)}
                    </h2>

                    <p className="mt-1 text-xs text-slate-500">
                        Reporting currency: USD
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    <Link
                        href={`/analytics?month=${previousMonth}`}
                        className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                        ← Previous
                    </Link>

                    <Link
                        href={`/analytics?month=${followingMonth}`}
                        className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                        Next →
                    </Link>

                    <Link
                        href="/analytics"
                        className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                    >
                        Current month
                    </Link>
                </div>
            </div>

            {/* FINANCIAL SUMMARY CARDS */}
            <div className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-5">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <p className="text-sm font-medium text-slate-500">
                        Recorded income
                    </p>

                    <p className="mt-3 text-2xl font-bold text-emerald-700">
                        {formatMoney(totalIncome)}
                    </p>

                    <p className="mt-2 text-xs text-slate-500">
                        {incomeCount} income{" "}
                        {incomeCount === 1
                            ? "transaction"
                            : "transactions"}
                    </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <p className="text-sm font-medium text-slate-500">
                        Gross expenses
                    </p>

                    <p className="mt-3 text-2xl font-bold text-rose-600">
                        {formatMoney(grossExpenses)}
                    </p>

                    <p className="mt-2 text-xs text-slate-500">
                        {expenseCount} expense{" "}
                        {expenseCount === 1
                            ? "transaction"
                            : "transactions"}
                    </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <p className="text-sm font-medium text-slate-500">
                        Refunds
                    </p>

                    <p className="mt-3 text-2xl font-bold text-sky-700">
                        {formatMoney(totalRefunds)}
                    </p>

                    <p className="mt-2 text-xs text-slate-500">
                        {refundCount} refund{" "}
                        {refundCount === 1
                            ? "transaction"
                            : "transactions"}
                    </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <p className="text-sm font-medium text-slate-500">
                        Net expenses
                    </p>

                    <p
                        className={`mt-3 text-2xl font-bold ${
                            netExpenses.lt(0)
                                ? "text-sky-700"
                                : "text-slate-900"
                        }`}
                    >
                        {formatMoney(netExpenses)}
                    </p>

                    <p className="mt-2 text-xs text-slate-500">
                        Gross expenses minus refunds
                    </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <p className="text-sm font-medium text-slate-500">
                        Net cash flow
                    </p>

                    <p
                        className={`mt-3 text-2xl font-bold ${
                            netCashFlow.gte(0)
                                ? "text-emerald-700"
                                : "text-rose-600"
                        }`}
                    >
                        {formatMoney(netCashFlow)}
                    </p>

                    <p className="mt-2 text-xs text-slate-500">
                        Income minus net expenses
                    </p>
                </div>
            </div>

            {/* CASH FLOW BREAKDOWN */}
            <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <h3 className="text-lg font-bold">
                    Monthly cash flow breakdown
                </h3>

                <p className="mt-1 text-sm text-slate-500">
                    How your recorded income, expenses,
                    and refunds affect your cash flow.
                </p>

                <div className="mt-5 divide-y divide-slate-100">
                    <div className="flex items-center justify-between gap-4 py-3">
                        <span className="text-sm text-slate-600">
                            Recorded income
                        </span>

                        <span className="font-semibold text-emerald-700">
                            +{formatMoney(totalIncome)}
                        </span>
                    </div>

                    <div className="flex items-center justify-between gap-4 py-3">
                        <span className="text-sm text-slate-600">
                            Gross expenses
                        </span>

                        <span className="font-semibold text-rose-600">
                            -{formatMoney(grossExpenses)}
                        </span>
                    </div>

                    <div className="flex items-center justify-between gap-4 py-3">
                        <span className="text-sm text-slate-600">
                            Refunds
                        </span>

                        <span className="font-semibold text-sky-700">
                            +{formatMoney(totalRefunds)}
                        </span>
                    </div>

                    <div className="flex items-center justify-between gap-4 py-4">
                        <span className="font-bold">
                            Net cash flow
                        </span>

                        <span
                            className={`text-xl font-bold ${
                                netCashFlow.gte(0)
                                    ? "text-emerald-700"
                                    : "text-rose-600"
                            }`}
                        >
                            {formatMoney(netCashFlow)}
                        </span>
                    </div>
                </div>

                <p className="mt-3 text-xs leading-5 text-slate-500">
                    Net cash flow represents recorded
                    income minus net expenses for the
                    selected month. It is not the same
                    as total account balances or total
                    savings.
                </p>

                {netExpenses.lt(0) && (
                    <p className="mt-4 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-700">
                        Refunds exceeded gross expenses
                        during this month. Negative net
                        expenses are retained for accurate
                        financial reporting.
                    </p>
                )}
            </div>

            {/* CATEGORY SPENDING */}
            <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h3 className="text-xl font-bold">
                            Spending by category
                        </h3>

                        <p className="mt-2 text-sm text-slate-500">
                            Understand your spending after
                            refunds in each category.
                        </p>
                    </div>

                    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                        {categories.length}{" "}
                        {categories.length === 1
                            ? "category"
                            : "categories"}
                    </span>
                </div>

                {categories.length === 0 ? (
                    <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
                        <p className="font-semibold text-slate-700">
                            No expenses or refunds recorded
                            this month
                        </p>

                        <p className="mt-2 text-sm text-slate-500">
                            Add an expense or refund
                            transaction to see your
                            spending breakdown.
                        </p>

                        <Link
                            href="/transactions/new"
                            className="mt-5 inline-block rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700"
                        >
                            Add transaction
                        </Link>
                    </div>
                ) : (
                    <div className="mt-8 space-y-6">
                        {categories.map((category) => (
                            <div
                                key={category.name}
                                className="rounded-xl border border-slate-100 p-5"
                            >
                                {/* CATEGORY HEADER */}
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div>
                                        <h4 className="font-semibold text-slate-900">
                                            {category.name}
                                        </h4>

                                        <p className="mt-1 text-xs text-slate-500">
                                            {category.expenseCount}{" "}
                                            {category.expenseCount === 1
                                                ? "expense"
                                                : "expenses"}{" "}
                                            ·{" "}
                                            {category.refundCount}{" "}
                                            {category.refundCount === 1
                                                ? "refund"
                                                : "refunds"}
                                        </p>
                                    </div>

                                    <div className="text-right">
                                        <p
                                            className={`text-lg font-bold ${
                                                category.netSpending.lt(0)
                                                    ? "text-sky-700"
                                                    : "text-slate-900"
                                            }`}
                                        >
                                            {formatMoney(
                                                category.netSpending,
                                            )}
                                        </p>

                                        <p className="mt-1 text-xs text-slate-500">
                                            Net spending
                                        </p>
                                    </div>
                                </div>

                                {/* CATEGORY FINANCIAL BREAKDOWN */}
                                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                                    <div className="rounded-xl bg-slate-50 p-4">
                                        <p className="text-xs font-medium text-slate-500">
                                            Gross expenses
                                        </p>

                                        <p className="mt-2 text-lg font-bold text-rose-600">
                                            {formatMoney(
                                                category.grossExpenses,
                                            )}
                                        </p>
                                    </div>

                                    <div className="rounded-xl bg-sky-50 p-4">
                                        <p className="text-xs font-medium text-sky-700">
                                            Refunds
                                        </p>

                                        <p className="mt-2 text-lg font-bold text-sky-700">
                                            {formatMoney(
                                                category.refunds,
                                            )}
                                        </p>
                                    </div>

                                    <div className="rounded-xl bg-slate-50 p-4">
                                        <p className="text-xs font-medium text-slate-500">
                                            Net spending
                                        </p>

                                        <p
                                            className={`mt-2 text-lg font-bold ${
                                                category.netSpending.lt(0)
                                                    ? "text-sky-700"
                                                    : "text-slate-900"
                                            }`}
                                        >
                                            {formatMoney(
                                                category.netSpending,
                                            )}
                                        </p>
                                    </div>
                                </div>

                                {/* SPENDING DISTRIBUTION */}
                                {category.netSpending.gt(0) && (
                                    <div className="mt-5">
                                        <div className="flex items-center justify-between gap-3">
                                            <p className="text-xs text-slate-500">
                                                Share of positive
                                                net spending
                                            </p>

                                            <p className="text-sm font-semibold text-slate-700">
                                                {category.percentage.toFixed(
                                                    1,
                                                )}
                                                %
                                            </p>
                                        </div>

                                        <div className="mt-3 h-3 overflow-hidden rounded-full bg-slate-100">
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
                                )}

                                {/* NEGATIVE NET SPENDING */}
                                {category.netSpending.lt(0) && (
                                    <p className="mt-4 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-700">
                                        Refunds exceeded expenses
                                        in this category during
                                        the selected month.
                                    </p>
                                )}

                                {/* ZERO NET SPENDING */}
                                {category.netSpending.isZero() && (
                                    <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
                                        This category has no net
                                        spending for the selected
                                        month.
                                    </p>
                                )}
                            </div>
                        ))}
                    </div>
                )}

                {categories.length > 0 && (
                    <div className="mt-6 border-t border-slate-100 pt-5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <p className="font-semibold">
                                Total net expenses
                            </p>

                            <p
                                className={`text-xl font-bold ${
                                    netExpenses.lt(0)
                                        ? "text-sky-700"
                                        : "text-slate-900"
                                }`}
                            >
                                {formatMoney(netExpenses)}
                            </p>
                        </div>

                        <p className="mt-3 text-xs leading-5 text-slate-500">
                            Category percentages show the
                            distribution of positive net
                            spending. Categories with zero
                            or negative net spending are
                            excluded from the percentage
                            denominator but remain included
                            in financial totals.
                        </p>

                        {negativeCategoryCount > 0 && (
                            <p className="mt-3 text-xs font-medium text-sky-700">
                                {negativeCategoryCount}{" "}
                                {negativeCategoryCount === 1
                                    ? "category has"
                                    : "categories have"}{" "}
                                negative net spending.
                            </p>
                        )}
                    </div>
                )}
            </div>

            {/* ANALYTICS INFORMATION */}
            <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 text-sm leading-6 text-slate-500 shadow-sm">
                <h3 className="mb-3 font-semibold text-slate-700">
                    How analytics are calculated
                </h3>

                <div className="space-y-3">
                    <p>
                        Analytics include recorded USD
                        income, expense, and refund
                        transactions for the selected
                        month.
                    </p>

                    <p>
                        Refunds reduce expenses in their
                        corresponding categories rather
                        than increase ordinary income.
                    </p>

                    <p>
                        Transfers between accounts are
                        excluded to avoid counting
                        internal money movements as
                        income or spending.
                    </p>

                    <p>
                        Transactions in other currencies
                        are not converted or combined
                        with USD totals.
                    </p>

                    <p>
                        Net cash flow is calculated using
                        actual recorded income minus
                        net expenses, not planned
                        onboarding income.
                    </p>
                </div>
            </div>
        </>
    );
}

export default function AnalyticsPage({
                                          searchParams,
                                      }: AnalyticsPageProps) {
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
                        Spending Analytics
                    </h1>

                    <p className="mt-2 text-sm text-slate-500">
                        Understand your income, expenses,
                        refunds, and spending habits
                        over time.
                    </p>
                </div>

                <Suspense
                    fallback={
                        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
                            Loading analytics...
                        </div>
                    }
                >
                    <AnalyticsContent
                        searchParams={searchParams}
                    />
                </Suspense>
            </div>
        </main>
    );
}