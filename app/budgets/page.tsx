
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/require-user";

type BudgetsPageProps = {
    searchParams?: Promise<{
        [key: string]: string | string[] | undefined;
    }>;
};

function formatMoney(amount: number) {
    return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
    }).format(amount);
}

function parseMonth(value: string): Date | null {
    const match = /^(\d{4})-(\d{2})$/.exec(value);

    if (!match) {
        return null;
    }

    const year = Number(match[1]);
    const month = Number(match[2]);

    if (
        year < 2000 ||
        year > 2100 ||
        month < 1 ||
        month > 12
    ) {
        return null;
    }

    return new Date(Date.UTC(year, month - 1, 1));
}

function monthValue(date: Date) {
    return date.toISOString().slice(0, 7);
}

function shiftMonth(date: Date, offset: number) {
    return new Date(
        Date.UTC(
            date.getUTCFullYear(),
            date.getUTCMonth() + offset,
            1,
        ),
    );
}

function formatMonth(date: Date) {
    return new Intl.DateTimeFormat("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
    }).format(date);
}

async function BudgetsContent({
                                  searchParams,
                              }: BudgetsPageProps) {
    await connection();

    const userId = await requireUser();
    const params = (await searchParams) ?? {};

    const currentMonth = new Date()
        .toISOString()
        .slice(0, 7);

    const requestedMonth =
        typeof params.month === "string"
            ? params.month
            : currentMonth;

    const selectedMonth =
        parseMonth(requestedMonth) ??
        parseMonth(currentMonth)!;

    const nextMonth = shiftMonth(selectedMonth, 1);

    // Find recurring budgets that are active
    // and have started by the selected month.
    const recurringBudgets =
        await prisma.recurringBudget.findMany({
            where: {
                userId,
                isActive: true,
                startMonth: {
                    lte: selectedMonth,
                },
            },
        });

    // Create this month's budgets if they don't exist.
    // Existing budgets are preserved.
    if (recurringBudgets.length > 0) {
        await prisma.budget.createMany({
            data: recurringBudgets.map((recurringBudget) => ({
                userId,
                category: recurringBudget.category,
                amount: recurringBudget.amount,
                month: selectedMonth,
            })),
            skipDuplicates: true,
        });
    }

    // Fetch the selected month's budgets and expenses.
    const [budgets, expenses] = await Promise.all([
        prisma.budget.findMany({
            where: {
                userId,
                month: selectedMonth,
            },
            orderBy: {
                category: "asc",
            },
        }),

        prisma.transaction.groupBy({
            by: ["category"],
            where: {
                userId,
                type: "EXPENSE",
                date: {
                    gte: selectedMonth,
                    lt: nextMonth,
                },
                account: {
                    currency: "USD",
                },
            },
            _sum: {
                amount: true,
            },
            _count: {
                _all: true,
            },
        }),
    ]);

    const spendingByCategory = new Map(
        expenses.map((item) => [
            item.category,
            Number(item._sum.amount ?? 0),
        ]),
    );

    const budgetItems = budgets.map((budget) => {
        const limit = Number(budget.amount);

        const spent =
            spendingByCategory.get(budget.category) ?? 0;

        const remaining = limit - spent;

        const percentage =
            limit > 0 ? (spent / limit) * 100 : 0;

        return {
            id: budget.id,
            category: budget.category,
            limit,
            spent,
            remaining,
            percentage,
        };
    });

    const totalBudget = budgetItems.reduce(
        (sum, item) => sum + item.limit,
        0,
    );

    const totalSpent = budgetItems.reduce(
        (sum, item) => sum + item.spent,
        0,
    );

    const totalRemaining = totalBudget - totalSpent;

    const previousMonthValue = monthValue(
        shiftMonth(selectedMonth, -1),
    );

    const nextMonthValue = monthValue(nextMonth);

    return (
        <>
            {/* MONTH NAVIGATION */}
            <div className="mt-8 flex flex-wrap items-end justify-between gap-4">
                <div>
                    <p className="text-sm font-medium text-slate-500">
                        Budget period
                    </p>

                    <h2 className="mt-1 text-2xl font-bold">
                        {formatMonth(selectedMonth)}
                    </h2>
                </div>

                <div className="flex flex-wrap gap-3">
                    <Link
                        href={`/budgets?month=${previousMonthValue}`}
                        className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                        ← Previous
                    </Link>

                    <Link
                        href={`/budgets?month=${nextMonthValue}`}
                        className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                        Next →
                    </Link>

                    <Link
                        href="/budgets"
                        className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                    >
                        Current month
                    </Link>
                </div>
            </div>

            {/* SUMMARY CARDS */}
            <div className="mt-6 grid gap-5 md:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                    <p className="text-sm font-medium text-slate-500">
                        Total budget
                    </p>

                    <p className="mt-3 text-3xl font-bold">
                        {formatMoney(totalBudget)}
                    </p>

                    <p className="mt-2 text-sm text-slate-500">
                        Across {budgets.length} categories
                    </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                    <p className="text-sm font-medium text-slate-500">
                        Budgeted spending
                    </p>

                    <p className="mt-3 text-3xl font-bold text-rose-600">
                        {formatMoney(totalSpent)}
                    </p>

                    <p className="mt-2 text-sm text-slate-500">
                        Expenses in budgeted categories
                    </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                    <p className="text-sm font-medium text-slate-500">
                        Remaining budget
                    </p>

                    <p
                        className={`mt-3 text-3xl font-bold ${
                            totalRemaining >= 0
                                ? "text-emerald-700"
                                : "text-rose-600"
                        }`}
                    >
                        {formatMoney(totalRemaining)}
                    </p>

                    <p className="mt-2 text-sm text-slate-500">
                        Budget minus recorded spending
                    </p>
                </div>
            </div>

            {/* CATEGORY BUDGETS */}
            <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <h3 className="text-xl font-bold">
                            Category budgets
                        </h3>

                        <p className="mt-2 text-sm text-slate-500">
                            Track your spending against monthly limits.
                        </p>
                    </div>

                    <Link
                        href={`/budgets/new?month=${monthValue(selectedMonth)}`}
                        className="rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700"
                    >
                        + Add budget
                    </Link>
                </div>

                {budgetItems.length === 0 ? (
                    <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
                        <p className="font-semibold text-slate-700">
                            No budgets for this month
                        </p>

                        <p className="mt-2 text-sm text-slate-500">
                            Create a budget to start tracking your
                            spending limits.
                        </p>

                        <Link
                            href={`/budgets/new?month=${monthValue(selectedMonth)}`}
                            className="mt-5 inline-block rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700"
                        >
                            Create your first budget
                        </Link>
                    </div>
                ) : (
                    <div className="mt-8 space-y-7">
                        {budgetItems.map((item) => {
                            const isOverBudget =
                                item.percentage > 100;

                            const isNearLimit =
                                item.percentage >= 80;

                            const progressColor = isOverBudget
                                ? "bg-rose-500"
                                : isNearLimit
                                    ? "bg-amber-500"
                                    : "bg-emerald-500";

                            return (
                                <div
                                    key={item.id}
                                    className="rounded-xl border border-slate-100 p-5"
                                >
                                    {/* CATEGORY HEADER */}
                                    <div className="flex flex-wrap items-start justify-between gap-4">
                                        <div>
                                            <h4 className="text-lg font-bold">
                                                {item.category}
                                            </h4>

                                            <p className="mt-1 text-sm text-slate-500">
                                                Monthly limit:{" "}
                                                {formatMoney(item.limit)}
                                            </p>
                                        </div>

                                        <div className="text-right">
                                            <p className="text-lg font-bold">
                                                {formatMoney(item.spent)}
                                            </p>

                                            <p className="mt-1 text-sm text-slate-500">
                                                Spent this month
                                            </p>
                                        </div>
                                    </div>

                                    {/* PROGRESS BAR */}
                                    <div className="mt-5 h-3 overflow-hidden rounded-full bg-slate-100">
                                        <div
                                            className={`h-full rounded-full ${progressColor}`}
                                            style={{
                                                width: `${Math.min(
                                                    Math.max(item.percentage, 0),
                                                    100,
                                                )}%`,
                                            }}
                                        />
                                    </div>

                                    {/* SPENDING STATUS */}
                                    <div className="mt-3 flex flex-wrap justify-between gap-3 text-sm">
                                        <p className="font-medium text-slate-600">
                                            {item.percentage.toFixed(1)}% used
                                        </p>

                                        <p
                                            className={
                                                item.remaining >= 0
                                                    ? "font-semibold text-emerald-700"
                                                    : "font-semibold text-rimport Link from \"next/link\";\n" +
                                                    "import { Suspense } from \"react\";\n" +
                                                    "import { connection } from \"next/server\";\n" +
                                                    "import { Prisma, TransactionType } from \"@prisma/client\";\n" +
                                                    "import { prisma } from \"@/lib/prisma\";\n" +
                                                    "import { requireUser } from \"@/lib/require-user\";\n" +
                                                    "\n" +
                                                    "type BudgetsPageProps = {\n" +
                                                    "    searchParams?: Promise<{\n" +
                                                    "        [key: string]: string | string[] | undefined;\n" +
                                                    "    }>;\n" +
                                                    "};\n" +
                                                    "\n" +
                                                    "type CategorySpending = {\n" +
                                                    "    expenses: Prisma.Decimal;\n" +
                                                    "    refunds: Prisma.Decimal;\n" +
                                                    "};\n" +
                                                    "\n" +
                                                    "function formatMoney(\n" +
                                                    "    amount: number | string | Prisma.Decimal,\n" +
                                                    ") {\n" +
                                                    "    return new Intl.NumberFormat(\"en-US\", {\n" +
                                                    "        style: \"currency\",\n" +
                                                    "        currency: \"USD\",\n" +
                                                    "    }).format(Number(amount));\n" +
                                                    "}\n" +
                                                    "\n" +
                                                    "function parseMonth(value: string): Date | null {\n" +
                                                    "    const match = /^(\\d{4})-(\\d{2})$/.exec(value);\n" +
                                                    "\n" +
                                                    "    if (!match) {\n" +
                                                    "        return null;\n" +
                                                    "    }\n" +
                                                    "\n" +
                                                    "    const year = Number(match[1]);\n" +
                                                    "    const month = Number(match[2]);\n" +
                                                    "\n" +
                                                    "    if (\n" +
                                                    "        year < 2000 ||\n" +
                                                    "        year > 2100 ||\n" +
                                                    "        month < 1 ||\n" +
                                                    "        month > 12\n" +
                                                    "    ) {\n" +
                                                    "        return null;\n" +
                                                    "    }\n" +
                                                    "\n" +
                                                    "    return new Date(Date.UTC(year, month - 1, 1));\n" +
                                                    "}\n" +
                                                    "\n" +
                                                    "function monthValue(date: Date) {\n" +
                                                    "    return date.toISOString().slice(0, 7);\n" +
                                                    "}\n" +
                                                    "\n" +
                                                    "function shiftMonth(date: Date, offset: number) {\n" +
                                                    "    return new Date(\n" +
                                                    "        Date.UTC(\n" +
                                                    "            date.getUTCFullYear(),\n" +
                                                    "            date.getUTCMonth() + offset,\n" +
                                                    "            1,\n" +
                                                    "        ),\n" +
                                                    "    );\n" +
                                                    "}\n" +
                                                    "\n" +
                                                    "function formatMonth(date: Date) {\n" +
                                                    "    return new Intl.DateTimeFormat(\"en-US\", {\n" +
                                                    "        month: \"long\",\n" +
                                                    "        year: \"numeric\",\n" +
                                                    "        timeZone: \"UTC\",\n" +
                                                    "    }).format(date);\n" +
                                                    "}\n" +
                                                    "\n" +
                                                    "async function BudgetsContent({\n" +
                                                    "    searchParams,\n" +
                                                    "}: BudgetsPageProps) {\n" +
                                                    "    await connection();\n" +
                                                    "\n" +
                                                    "    const userId = await requireUser();\n" +
                                                    "    const params = (await searchParams) ?? {};\n" +
                                                    "\n" +
                                                    "    const currentMonth = new Date()\n" +
                                                    "        .toISOString()\n" +
                                                    "        .slice(0, 7);\n" +
                                                    "\n" +
                                                    "    const requestedMonth =\n" +
                                                    "        typeof params.month === \"string\"\n" +
                                                    "            ? params.month\n" +
                                                    "            : currentMonth;\n" +
                                                    "\n" +
                                                    "    const selectedMonth =\n" +
                                                    "        parseMonth(requestedMonth) ??\n" +
                                                    "        parseMonth(currentMonth)!;\n" +
                                                    "\n" +
                                                    "    const nextMonth = shiftMonth(selectedMonth, 1);\n" +
                                                    "\n" +
                                                    "    // Find recurring budgets that are active\n" +
                                                    "    // and have started by the selected month.\n" +
                                                    "    const recurringBudgets =\n" +
                                                    "        await prisma.recurringBudget.findMany({\n" +
                                                    "            where: {\n" +
                                                    "                userId,\n" +
                                                    "                isActive: true,\n" +
                                                    "                startMonth: {\n" +
                                                    "                    lte: selectedMonth,\n" +
                                                    "                },\n" +
                                                    "            },\n" +
                                                    "        });\n" +
                                                    "\n" +
                                                    "    // Create the selected month's budgets if\n" +
                                                    "    // they do not already exist.\n" +
                                                    "    // Existing budgets are preserved.\n" +
                                                    "    if (recurringBudgets.length > 0) {\n" +
                                                    "        await prisma.budget.createMany({\n" +
                                                    "            data: recurringBudgets.map(\n" +
                                                    "                (recurringBudget) => ({\n" +
                                                    "                    userId,\n" +
                                                    "                    category: recurringBudget.category,\n" +
                                                    "                    amount: recurringBudget.amount,\n" +
                                                    "                    month: selectedMonth,\n" +
                                                    "                }),\n" +
                                                    "            ),\n" +
                                                    "            skipDuplicates: true,\n" +
                                                    "        });\n" +
                                                    "    }\n" +
                                                    "\n" +
                                                    "    // Fetch the selected month's budgets,\n" +
                                                    "    // expenses, and refunds.\n" +
                                                    "    const [budgets, monthlySpending] =\n" +
                                                    "        await Promise.all([\n" +
                                                    "            prisma.budget.findMany({\n" +
                                                    "                where: {\n" +
                                                    "                    userId,\n" +
                                                    "                    month: selectedMonth,\n" +
                                                    "                },\n" +
                                                    "                orderBy: {\n" +
                                                    "                    category: \"asc\",\n" +
                                                    "                },\n" +
                                                    "            }),\n" +
                                                    "\n" +
                                                    "            prisma.transaction.groupBy({\n" +
                                                    "                by: [\"category\", \"type\"],\n" +
                                                    "                where: {\n" +
                                                    "                    userId,\n" +
                                                    "                    type: {\n" +
                                                    "                        in: [\n" +
                                                    "                            TransactionType.EXPENSE,\n" +
                                                    "                            TransactionType.REFUND,\n" +
                                                    "                        ],\n" +
                                                    "                    },\n" +
                                                    "                    date: {\n" +
                                                    "                        gte: selectedMonth,\n" +
                                                    "                        lt: nextMonth,\n" +
                                                    "                    },\n" +
                                                    "                    account: {\n" +
                                                    "                        currency: \"USD\",\n" +
                                                    "                    },\n" +
                                                    "                },\n" +
                                                    "                _sum: {\n" +
                                                    "                    amount: true,\n" +
                                                    "                },\n" +
                                                    "            }),\n" +
                                                    "        ]);\n" +
                                                    "\n" +
                                                    "    // Keep gross expenses and refunds separate\n" +
                                                    "    // for each spending category.\n" +
                                                    "    const spendingByCategory =\n" +
                                                    "        new Map<string, CategorySpending>();\n" +
                                                    "\n" +
                                                    "    for (const item of monthlySpending) {\n" +
                                                    "        const totals =\n" +
                                                    "            spendingByCategory.get(item.category) ?? {\n" +
                                                    "                expenses: new Prisma.Decimal(0),\n" +
                                                    "                refunds: new Prisma.Decimal(0),\n" +
                                                    "            };\n" +
                                                    "\n" +
                                                    "        const amount = new Prisma.Decimal(\n" +
                                                    "            item._sum.amount ?? 0,\n" +
                                                    "        );\n" +
                                                    "\n" +
                                                    "        if (item.type === TransactionType.EXPENSE) {\n" +
                                                    "            totals.expenses =\n" +
                                                    "                totals.expenses.plus(amount);\n" +
                                                    "        }\n" +
                                                    "\n" +
                                                    "        if (item.type === TransactionType.REFUND) {\n" +
                                                    "            totals.refunds =\n" +
                                                    "                totals.refunds.plus(amount);\n" +
                                                    "        }\n" +
                                                    "\n" +
                                                    "        spendingByCategory.set(\n" +
                                                    "            item.category,\n" +
                                                    "            totals,\n" +
                                                    "        );\n" +
                                                    "    }\n" +
                                                    "\n" +
                                                    "    // Calculate refund-adjusted budget spending.\n" +
                                                    "    const budgetItems = budgets.map((budget) => {\n" +
                                                    "        const limit = new Prisma.Decimal(\n" +
                                                    "            budget.amount,\n" +
                                                    "        );\n" +
                                                    "\n" +
                                                    "        const categoryTotals =\n" +
                                                    "            spendingByCategory.get(budget.category) ?? {\n" +
                                                    "                expenses: new Prisma.Decimal(0),\n" +
                                                    "                refunds: new Prisma.Decimal(0),\n" +
                                                    "            };\n" +
                                                    "\n" +
                                                    "        const grossExpenses =\n" +
                                                    "            categoryTotals.expenses;\n" +
                                                    "\n" +
                                                    "        const refunds =\n" +
                                                    "            categoryTotals.refunds;\n" +
                                                    "\n" +
                                                    "        // Refunds reduce spending rather than\n" +
                                                    "        // increase ordinary income.\n" +
                                                    "        const spent = grossExpenses.minus(refunds);\n" +
                                                    "\n" +
                                                    "        const remaining = limit.minus(spent);\n" +
                                                    "\n" +
                                                    "        const percentage = limit.gt(0)\n" +
                                                    "            ? spent\n" +
                                                    "                  .dividedBy(limit)\n" +
                                                    "                  .times(100)\n" +
                                                    "                  .toNumber()\n" +
                                                    "            : 0;\n" +
                                                    "\n" +
                                                    "        return {\n" +
                                                    "            id: budget.id,\n" +
                                                    "            category: budget.category,\n" +
                                                    "            limit,\n" +
                                                    "            grossExpenses,\n" +
                                                    "            refunds,\n" +
                                                    "            spent,\n" +
                                                    "            remaining,\n" +
                                                    "            percentage,\n" +
                                                    "        };\n" +
                                                    "    });\n" +
                                                    "\n" +
                                                    "    // Calculate totals for budgeted categories only.\n" +
                                                    "    const totalBudget = budgetItems.reduce(\n" +
                                                    "        (sum, item) => sum.plus(item.limit),\n" +
                                                    "        new Prisma.Decimal(0),\n" +
                                                    "    );\n" +
                                                    "\n" +
                                                    "    const totalGrossExpenses = budgetItems.reduce(\n" +
                                                    "        (sum, item) => sum.plus(item.grossExpenses),\n" +
                                                    "        new Prisma.Decimal(0),\n" +
                                                    "    );\n" +
                                                    "\n" +
                                                    "    const totalRefunds = budgetItems.reduce(\n" +
                                                    "        (sum, item) => sum.plus(item.refunds),\n" +
                                                    "        new Prisma.Decimal(0),\n" +
                                                    "    );\n" +
                                                    "\n" +
                                                    "    const totalSpent =\n" +
                                                    "        totalGrossExpenses.minus(totalRefunds);\n" +
                                                    "\n" +
                                                    "    const totalRemaining =\n" +
                                                    "        totalBudget.minus(totalSpent);\n" +
                                                    "\n" +
                                                    "    const overallBudgetPercentage =\n" +
                                                    "        totalBudget.gt(0)\n" +
                                                    "            ? totalSpent\n" +
                                                    "                  .dividedBy(totalBudget)\n" +
                                                    "                  .times(100)\n" +
                                                    "                  .toNumber()\n" +
                                                    "            : 0;\n" +
                                                    "\n" +
                                                    "    const overBudgetCount = budgetItems.filter(\n" +
                                                    "        (item) => item.spent.gt(item.limit),\n" +
                                                    "    ).length;\n" +
                                                    "\n" +
                                                    "    const previousMonthValue = monthValue(\n" +
                                                    "        shiftMonth(selectedMonth, -1),\n" +
                                                    "    );\n" +
                                                    "\n" +
                                                    "    const nextMonthValue = monthValue(nextMonth);\n" +
                                                    "\n" +
                                                    "    return (\n" +
                                                    "        <>\n" +
                                                    "            {/* MONTH NAVIGATION */}\n" +
                                                    "            <div className=\"mt-8 flex flex-wrap items-end justify-between gap-4\">\n" +
                                                    "                <div>\n" +
                                                    "                    <p className=\"text-sm font-medium text-slate-500\">\n" +
                                                    "                        Budget period\n" +
                                                    "                    </p>\n" +
                                                    "\n" +
                                                    "                    <h2 className=\"mt-1 text-2xl font-bold\">\n" +
                                                    "                        {formatMonth(selectedMonth)}\n" +
                                                    "                    </h2>\n" +
                                                    "\n" +
                                                    "                    <p className=\"mt-1 text-xs text-slate-500\">\n" +
                                                    "                        Budget currency: USD\n" +
                                                    "                    </p>\n" +
                                                    "                </div>\n" +
                                                    "\n" +
                                                    "                <div className=\"flex flex-wrap gap-3\">\n" +
                                                    "                    <Link\n" +
                                                    "                        href={`/budgets?month=${previousMonthValue}`}\n" +
                                                    "                        className=\"rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50\"\n" +
                                                    "                    >\n" +
                                                    "                        ← Previous\n" +
                                                    "                    </Link>\n" +
                                                    "\n" +
                                                    "                    <Link\n" +
                                                    "                        href={`/budgets?month=${nextMonthValue}`}\n" +
                                                    "                        className=\"rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50\"\n" +
                                                    "                    >\n" +
                                                    "                        Next →\n" +
                                                    "                    </Link>\n" +
                                                    "\n" +
                                                    "                    <Link\n" +
                                                    "                        href=\"/budgets\"\n" +
                                                    "                        className=\"rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700\"\n" +
                                                    "                    >\n" +
                                                    "                        Current month\n" +
                                                    "                    </Link>\n" +
                                                    "                </div>\n" +
                                                    "            </div>\n" +
                                                    "\n" +
                                                    "            {/* SUMMARY CARDS */}\n" +
                                                    "            <div className=\"mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-5\">\n" +
                                                    "                <div className=\"rounded-2xl border border-slate-200 bg-white p-5 shadow-sm\">\n" +
                                                    "                    <p className=\"text-sm font-medium text-slate-500\">\n" +
                                                    "                        Total budget\n" +
                                                    "                    </p>\n" +
                                                    "\n" +
                                                    "                    <p className=\"mt-3 text-2xl font-bold\">\n" +
                                                    "                        {formatMoney(totalBudget)}\n" +
                                                    "                    </p>\n" +
                                                    "\n" +
                                                    "                    <p className=\"mt-2 text-xs text-slate-500\">\n" +
                                                    "                        Across {budgets.length}{\" \"}\n" +
                                                    "                        {budgets.length === 1\n" +
                                                    "                            ? \"category\"\n" +
                                                    "                            : \"categories\"}\n" +
                                                    "                    </p>\n" +
                                                    "                </div>\n" +
                                                    "\n" +
                                                    "                <div className=\"rounded-2xl border border-slate-200 bg-white p-5 shadow-sm\">\n" +
                                                    "                    <p className=\"text-sm font-medium text-slate-500\">\n" +
                                                    "                        Gross expenses\n" +
                                                    "                    </p>\n" +
                                                    "\n" +
                                                    "                    <p className=\"mt-3 text-2xl font-bold text-rose-600\">\n" +
                                                    "                        {formatMoney(totalGrossExpenses)}\n" +
                                                    "                    </p>\n" +
                                                    "\n" +
                                                    "                    <p className=\"mt-2 text-xs text-slate-500\">\n" +
                                                    "                        Expenses before refunds\n" +
                                                    "                    </p>\n" +
                                                    "                </div>\n" +
                                                    "\n" +
                                                    "                <div className=\"rounded-2xl border border-slate-200 bg-white p-5 shadow-sm\">\n" +
                                                    "                    <p className=\"text-sm font-medium text-slate-500\">\n" +
                                                    "                        Refunds\n" +
                                                    "                    </p>\n" +
                                                    "\n" +
                                                    "                    <p className=\"mt-3 text-2xl font-bold text-sky-700\">\n" +
                                                    "                        {formatMoney(totalRefunds)}\n" +
                                                    "                    </p>\n" +
                                                    "\n" +
                                                    "                    <p className=\"mt-2 text-xs text-slate-500\">\n" +
                                                    "                        Refunds in budgeted categories\n" +
                                                    "                    </p>\n" +
                                                    "                </div>\n" +
                                                    "\n" +
                                                    "                <div className=\"rounded-2xl border border-slate-200 bg-white p-5 shadow-sm\">\n" +
                                                    "                    <p className=\"text-sm font-medium text-slate-500\">\n" +
                                                    "                        Net spending\n" +
                                                    "                    </p>\n" +
                                                    "\n" +
                                                    "                    <p\n" +
                                                    "                        className={`mt-3 text-2xl font-bold ${\n" +
                                                    "                            totalSpent.lt(0)\n" +
                                                    "                                ? \"text-sky-700\"\n" +
                                                    "                                : \"text-rose-600\"\n" +
                                                    "                        }`}\n" +
                                                    "                    >\n" +
                                                    "                        {formatMoney(totalSpent)}\n" +
                                                    "                    </p>\n" +
                                                    "\n" +
                                                    "                    <p className=\"mt-2 text-xs text-slate-500\">\n" +
                                                    "                        Gross expenses minus refunds\n" +
                                                    "                    </p>\n" +
                                                    "                </div>\n" +
                                                    "\n" +
                                                    "                <div className=\"rounded-2xl border border-slate-200 bg-white p-5 shadow-sm\">\n" +
                                                    "                    <p className=\"text-sm font-medium text-slate-500\">\n" +
                                                    "                        Remaining budget\n" +
                                                    "                    </p>\n" +
                                                    "\n" +
                                                    "                    <p\n" +
                                                    "                        className={`mt-3 text-2xl font-bold ${\n" +
                                                    "                            totalRemaining.gte(0)\n" +
                                                    "                                ? \"text-emerald-700\"\n" +
                                                    "                                : \"text-rose-600\"\n" +
                                                    "                        }`}\n" +
                                                    "                    >\n" +
                                                    "                        {formatMoney(totalRemaining)}\n" +
                                                    "                    </p>\n" +
                                                    "\n" +
                                                    "                    <p className=\"mt-2 text-xs text-slate-500\">\n" +
                                                    "                        Total budget minus net spending\n" +
                                                    "                    </p>\n" +
                                                    "                </div>\n" +
                                                    "            </div>\n" +
                                                    "\n" +
                                                    "            {/* OVERALL BUDGET USAGE */}\n" +
                                                    "            {budgetItems.length > 0 && (\n" +
                                                    "                <div className=\"mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm\">\n" +
                                                    "                    <div className=\"flex flex-wrap items-center justify-between gap-3\">\n" +
                                                    "                        <div>\n" +
                                                    "                            <h3 className=\"font-bold\">\n" +
                                                    "                                Overall budget usage\n" +
                                                    "                            </h3>\n" +
                                                    "\n" +
                                                    "                            <p className=\"mt-1 text-sm text-slate-500\">\n" +
                                                    "                                Spending after refunds across\n" +
                                                    "                                all budgeted categories\n" +
                                                    "                            </p>\n" +
                                                    "                        </div>\n" +
                                                    "\n" +
                                                    "                        <p className=\"text-lg font-bold text-slate-700\">\n" +
                                                    "                            {overallBudgetPercentage.toFixed(1)}%\n" +
                                                    "                        </p>\n" +
                                                    "                    </div>\n" +
                                                    "\n" +
                                                    "                    <div className=\"mt-5 h-3 overflow-hidden rounded-full bg-slate-100\">\n" +
                                                    "                        <div\n" +
                                                    "                            className={`h-full rounded-full ${\n" +
                                                    "                                overallBudgetPercentage > 100\n" +
                                                    "                                    ? \"bg-rose-500\"\n" +
                                                    "                                    : overallBudgetPercentage >= 80\n" +
                                                    "                                        ? \"bg-amber-500\"\n" +
                                                    "                                        : \"bg-emerald-500\"\n" +
                                                    "                            }`}\n" +
                                                    "                            style={{\n" +
                                                    "                                width: `${Math.min(\n" +
                                                    "                                    Math.max(\n" +
                                                    "                                        overallBudgetPercentage,\n" +
                                                    "                                        0,\n" +
                                                    "                                    ),\n" +
                                                    "                                    100,\n" +
                                                    "                                )}%`,\n" +
                                                    "                            }}\n" +
                                                    "                        />\n" +
                                                    "                    </div>\n" +
                                                    "\n" +
                                                    "                    <div className=\"mt-3 flex flex-wrap justify-between gap-3 text-sm\">\n" +
                                                    "                        <p className=\"text-slate-500\">\n" +
                                                    "                            {formatMoney(totalSpent)} net spending\n" +
                                                    "                        </p>\n" +
                                                    "\n" +
                                                    "                        <p\n" +
                                                    "                            className={\n" +
                                                    "                                totalRemaining.gte(0)\n" +
                                                    "                                    ? \"font-semibold text-emerald-700\"\n" +
                                                    "                                    : \"font-semibold text-rose-600\"\n" +
                                                    "                            }\n" +
                                                    "                        >\n" +
                                                    "                            {totalRemaining.gte(0)\n" +
                                                    "                                ? `${formatMoney(\n" +
                                                    "                                      totalRemaining,\n" +
                                                    "                                  )} remaining`\n" +
                                                    "                                : `${formatMoney(\n" +
                                                    "                                      totalRemaining.abs(),\n" +
                                                    "                                  )} over budget`}\n" +
                                                    "                        </p>\n" +
                                                    "                    </div>\n" +
                                                    "\n" +
                                                    "                    {overBudgetCount > 0 && (\n" +
                                                    "                        <p className=\"mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700\">\n" +
                                                    "                            {overBudgetCount}{\" \"}\n" +
                                                    "                            {overBudgetCount === 1\n" +
                                                    "                                ? \"category is\"\n" +
                                                    "                                : \"categories are\"}{\" \"}\n" +
                                                    "                            over budget.\n" +
                                                    "                        </p>\n" +
                                                    "                    )}\n" +
                                                    "\n" +
                                                    "                    {totalSpent.lt(0) && (\n" +
                                                    "                        <p className=\"mt-4 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-700\">\n" +
                                                    "                            Refunds exceeded expenses in\n" +
                                                    "                            budgeted categories during the\n" +
                                                    "                            selected month.\n" +
                                                    "                        </p>\n" +
                                                    "                    )}\n" +
                                                    "                </div>\n" +
                                                    "            )}\n" +
                                                    "\n" +
                                                    "            {/* CATEGORY BUDGETS */}\n" +
                                                    "            <div className=\"mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8\">\n" +
                                                    "                <div className=\"flex flex-wrap items-center justify-between gap-4\">\n" +
                                                    "                    <div>\n" +
                                                    "                        <h3 className=\"text-xl font-bold\">\n" +
                                                    "                            Category budgets\n" +
                                                    "                        </h3>\n" +
                                                    "\n" +
                                                    "                        <p className=\"mt-2 text-sm text-slate-500\">\n" +
                                                    "                            Track your net spending against\n" +
                                                    "                            monthly limits.\n" +
                                                    "                        </p>\n" +
                                                    "                    </div>\n" +
                                                    "\n" +
                                                    "                    <Link\n" +
                                                    "                        href={`/budgets/new?month=${monthValue(\n" +
                                                    "                            selectedMonth,\n" +
                                                    "                        )}`}\n" +
                                                    "                        className=\"rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700\"\n" +
                                                    "                    >\n" +
                                                    "                        + Add budget\n" +
                                                    "                    </Link>\n" +
                                                    "                </div>\n" +
                                                    "\n" +
                                                    "                {budgetItems.length === 0 ? (\n" +
                                                    "                    <div className=\"mt-8 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center\">\n" +
                                                    "                        <p className=\"font-semibold text-slate-700\">\n" +
                                                    "                            No budgets for this month\n" +
                                                    "                        </p>\n" +
                                                    "\n" +
                                                    "                        <p className=\"mt-2 text-sm text-slate-500\">\n" +
                                                    "                            Create a budget to start tracking\n" +
                                                    "                            your spending limits.\n" +
                                                    "                        </p>\n" +
                                                    "\n" +
                                                    "                        <Link\n" +
                                                    "                            href={`/budgets/new?month=${monthValue(\n" +
                                                    "                                selectedMonth,\n" +
                                                    "                            )}`}\n" +
                                                    "                            className=\"mt-5 inline-block rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700\"\n" +
                                                    "                        >\n" +
                                                    "                            Create your first budget\n" +
                                                    "                        </Link>\n" +
                                                    "                    </div>\n" +
                                                    "                ) : (\n" +
                                                    "                    <div className=\"mt-8 space-y-7\">\n" +
                                                    "                        {budgetItems.map((item) => {\n" +
                                                    "                            const isOverBudget =\n" +
                                                    "                                item.spent.gt(item.limit);\n" +
                                                    "\n" +
                                                    "                            const isNearLimit =\n" +
                                                    "                                item.percentage >= 80;\n" +
                                                    "\n" +
                                                    "                            const progressColor =\n" +
                                                    "                                isOverBudget\n" +
                                                    "                                    ? \"bg-rose-500\"\n" +
                                                    "                                    : isNearLimit\n" +
                                                    "                                        ? \"bg-amber-500\"\n" +
                                                    "                                        : \"bg-emerald-500\";\n" +
                                                    "\n" +
                                                    "                            return (\n" +
                                                    "                                <div\n" +
                                                    "                                    key={item.id}\n" +
                                                    "                                    className=\"rounded-xl border border-slate-100 p-5\"\n" +
                                                    "                                >\n" +
                                                    "                                    {/* CATEGORY HEADER */}\n" +
                                                    "                                    <div className=\"flex flex-wrap items-start justify-between gap-4\">\n" +
                                                    "                                        <div>\n" +
                                                    "                                            <h4 className=\"text-lg font-bold\">\n" +
                                                    "                                                {item.category}\n" +
                                                    "                                            </h4>\n" +
                                                    "\n" +
                                                    "                                            <p className=\"mt-1 text-sm text-slate-500\">\n" +
                                                    "                                                Monthly limit:{\" \"}\n" +
                                                    "                                                {formatMoney(\n" +
                                                    "                                                    item.limit,\n" +
                                                    "                                                )}\n" +
                                                    "                                            </p>\n" +
                                                    "                                        </div>\n" +
                                                    "\n" +
                                                    "                                        <div className=\"text-right\">\n" +
                                                    "                                            <p\n" +
                                                    "                                                className={`text-lg font-bold ${\n" +
                                                    "                                                    item.spent.lt(0)\n" +
                                                    "                                                        ? \"text-sky-700\"\n" +
                                                    "                                                        : \"text-slate-900\"\n" +
                                                    "                                                }`}\n" +
                                                    "                                            >\n" +
                                                    "                                                {formatMoney(\n" +
                                                    "                                                    item.spent,\n" +
                                                    "                                                )}\n" +
                                                    "                                            </p>\n" +
                                                    "\n" +
                                                    "                                            <p className=\"mt-1 text-sm text-slate-500\">\n" +
                                                    "                                                Net spending\n" +
                                                    "                                            </p>\n" +
                                                    "                                        </div>\n" +
                                                    "                                    </div>\n" +
                                                    "\n" +
                                                    "                                    {/* EXPENSE AND REFUND BREAKDOWN */}\n" +
                                                    "                                    <div className=\"mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3\">\n" +
                                                    "                                        <div className=\"rounded-xl bg-slate-50 p-4\">\n" +
                                                    "                                            <p className=\"text-xs font-medium text-slate-500\">\n" +
                                                    "                                                Gross expenses\n" +
                                                    "                                            </p>\n" +
                                                    "\n" +
                                                    "                                            <p className=\"mt-2 text-lg font-bold text-rose-600\">\n" +
                                                    "                                                {formatMoney(\n" +
                                                    "                                                    item.grossExpenses,\n" +
                                                    "                                                )}\n" +
                                                    "                                            </p>\n" +
                                                    "                                        </div>\n" +
                                                    "\n" +
                                                    "                                        <div className=\"rounded-xl bg-sky-50 p-4\">\n" +
                                                    "                                            <p className=\"text-xs font-medium text-sky-700\">\n" +
                                                    "                                                Refunds\n" +
                                                    "                                            </p>\n" +
                                                    "\n" +
                                                    "                                            <p className=\"mt-2 text-lg font-bold text-sky-700\">\n" +
                                                    "                                                {formatMoney(\n" +
                                                    "                                                    item.refunds,\n" +
                                                    "                                                )}\n" +
                                                    "                                            </p>\n" +
                                                    "                                        </div>\n" +
                                                    "\n" +
                                                    "                                        <div className=\"rounded-xl bg-slate-50 p-4\">\n" +
                                                    "                                            <p className=\"text-xs font-medium text-slate-500\">\n" +
                                                    "                                                Net spending\n" +
                                                    "                                            </p>\n" +
                                                    "\n" +
                                                    "                                            <p\n" +
                                                    "                                                className={`mt-2 text-lg font-bold ${\n" +
                                                    "                                                    item.spent.lt(0)\n" +
                                                    "                                                        ? \"text-sky-700\"\n" +
                                                    "                                                        : \"text-slate-900\"\n" +
                                                    "                                                }`}\n" +
                                                    "                                            >\n" +
                                                    "                                                {formatMoney(\n" +
                                                    "                                                    item.spent,\n" +
                                                    "                                                )}\n" +
                                                    "                                            </p>\n" +
                                                    "                                        </div>\n" +
                                                    "                                    </div>\n" +
                                                    "\n" +
                                                    "                                    {/* PROGRESS BAR */}\n" +
                                                    "                                    <div className=\"mt-5 h-3 overflow-hidden rounded-full bg-slate-100\">\n" +
                                                    "                                        <div\n" +
                                                    "                                            className={`h-full rounded-full ${progressColor}`}\n" +
                                                    "                                            style={{\n" +
                                                    "                                                width: `${Math.min(\n" +
                                                    "                                                    Math.max(\n" +
                                                    "                                                        item.percentage,\n" +
                                                    "                                                        0,\n" +
                                                    "                                                    ),\n" +
                                                    "                                                    100,\n" +
                                                    "                                                )}%`,\n" +
                                                    "                                            }}\n" +
                                                    "                                        />\n" +
                                                    "                                    </div>\n" +
                                                    "\n" +
                                                    "                                    {/* SPENDING STATUS */}\n" +
                                                    "                                    <div className=\"mt-3 flex flex-wrap justify-between gap-3 text-sm\">\n" +
                                                    "                                        <p className=\"font-medium text-slate-600\">\n" +
                                                    "                                            {item.percentage.toFixed(1)}%\n" +
                                                    "                                            used\n" +
                                                    "                                        </p>\n" +
                                                    "\n" +
                                                    "                                        <p\n" +
                                                    "                                            className={\n" +
                                                    "                                                item.remaining.gte(0)\n" +
                                                    "                                                    ? \"font-semibold text-emerald-700\"\n" +
                                                    "                                                    : \"font-semibold text-rose-600\"\n" +
                                                    "                                            }\n" +
                                                    "                                        >\n" +
                                                    "                                            {item.remaining.gte(0)\n" +
                                                    "                                                ? `${formatMoney(\n" +
                                                    "                                                      item.remaining,\n" +
                                                    "                                                  )} remaining`\n" +
                                                    "                                                : `${formatMoney(\n" +
                                                    "                                                      item.remaining.abs(),\n" +
                                                    "                                                  )} over budget`}\n" +
                                                    "                                        </p>\n" +
                                                    "                                    </div>\n" +
                                                    "\n" +
                                                    "                                    {/* OVER-BUDGET WARNING */}\n" +
                                                    "                                    {isOverBudget && (\n" +
                                                    "                                        <p className=\"mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700\">\n" +
                                                    "                                            You&apos;ve exceeded\n" +
                                                    "                                            this category&apos;s\n" +
                                                    "                                            monthly budget.\n" +
                                                    "                                        </p>\n" +
                                                    "                                    )}\n" +
                                                    "\n" +
                                                    "                                    {/* REFUND INFORMATION */}\n" +
                                                    "                                    {item.spent.lt(0) && (\n" +
                                                    "                                        <p className=\"mt-3 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-700\">\n" +
                                                    "                                            Refunds exceeded\n" +
                                                    "                                            expenses in this\n" +
                                                    "                                            category during the\n" +
                                                    "                                            selected month.\n" +
                                                    "                                            Negative net spending\n" +
                                                    "                                            is retained for\n" +
                                                    "                                            accurate reporting.\n" +
                                                    "                                        </p>\n" +
                                                    "                                    )}\n" +
                                                    "\n" +
                                                    "                                    {/* EDIT AND DELETE ACTIONS */}\n" +
                                                    "                                    <div className=\"mt-5 flex flex-wrap gap-3 border-t border-slate-100 pt-4\">\n" +
                                                    "                                        <Link\n" +
                                                    "                                            href={`/budgets/${item.id}/edit`}\n" +
                                                    "                                            className=\"rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50\"\n" +
                                                    "                                        >\n" +
                                                    "                                            Edit budget\n" +
                                                    "                                        </Link>\n" +
                                                    "\n" +
                                                    "                                        <Link\n" +
                                                    "                                            href={`/budgets/${item.id}/delete`}\n" +
                                                    "                                            className=\"rounded-lg border border-rose-200 px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-50\"\n" +
                                                    "                                        >\n" +
                                                    "                                            Delete budget\n" +
                                                    "                                        </Link>\n" +
                                                    "                                    </div>\n" +
                                                    "                                </div>\n" +
                                                    "                            );\n" +
                                                    "                        })}\n" +
                                                    "                    </div>\n" +
                                                    "                )}\n" +
                                                    "            </div>\n" +
                                                    "\n" +
                                                    "            {/* FOOTNOTE */}\n" +
                                                    "            <div className=\"mt-6 space-y-2 text-sm leading-6 text-slate-500\">\n" +
                                                    "                <p>\n" +
                                                    "                    Budgets track USD expenses and refunds\n" +
                                                    "                    for the selected month. Refunds reduce\n" +
                                                    "                    spending in their corresponding\n" +
                                                    "                    categories. Income and transfers are\n" +
                                                    "                    excluded.\n" +
                                                    "                </p>\n" +
                                                    "\n" +
                                                    "                <p>\n" +
                                                    "                    Transactions in other currencies and\n" +
                                                    "                    categories without a budget are not\n" +
                                                    "                    included in the summary totals.\n" +
                                                    "                </p>\n" +
                                                    "\n" +
                                                    "                <p>\n" +
                                                    "                    Net spending may be negative when\n" +
                                                    "                    refunds exceed expenses. Progress bars\n" +
                                                    "                    are visually limited to 0–100%, while\n" +
                                                    "                    actual financial amounts and percentages\n" +
                                                    "                    are preserved.\n" +
                                                    "                </p>\n" +
                                                    "            </div>\n" +
                                                    "        </>\n" +
                                                    "    );\n" +
                                                    "}\n" +
                                                    "\n" +
                                                    "export default function BudgetsPage({\n" +
                                                    "    searchParams,\n" +
                                                    "}: BudgetsPageProps) {\n" +
                                                    "    return (\n" +
                                                    "        <main className=\"min-h-screen bg-[#f7f8fa] px-5 py-10 text-slate-900\">\n" +
                                                    "            <div className=\"mx-auto max-w-6xl\">\n" +
                                                    "                <Link\n" +
                                                    "                    href=\"/dashboard\"\n" +
                                                    "                    className=\"text-sm font-semibold text-emerald-700 hover:text-emerald-800\"\n" +
                                                    "                >\n" +
                                                    "                    ← Back to dashboard\n" +
                                                    "                </Link>\n" +
                                                    "\n" +
                                                    "                <div className=\"mt-6\">\n" +
                                                    "                    <h1 className=\"text-3xl font-bold tracking-tight\">\n" +
                                                    "                        Monthly Budgets\n" +
                                                    "                    </h1>\n" +
                                                    "\n" +
                                                    "                    <p className=\"mt-2 text-sm text-slate-500\">\n" +
                                                    "                        Plan your spending and stay on track\n" +
                                                    "                        with category-based monthly budgets.\n" +
                                                    "                    </p>\n" +
                                                    "                </div>\n" +
                                                    "\n" +
                                                    "                <Suspense\n" +
                                                    "                    fallback={\n" +
                                                    "                        <div className=\"mt-8 rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500\">\n" +
                                                    "                            Loading budgets...\n" +
                                                    "                        </div>\n" +
                                                    "                    }\n" +
                                                    "                >\n" +
                                                    "                    <BudgetsContent\n" +
                                                    "                        searchParams={\n" +
                                                    "                            searchParams ??\n" +
                                                    "                            Promise.resolve({})\n" +
                                                    "                        }\n" +
                                                    "                    />\n" +
                                                    "                </Suspense>\n" +
                                                    "            </div>\n" +
                                                    "        </main>\n" +
                                                    "    );\n" +
                                                    "}ose-600"
                                            }
                                        >
                                            {item.remaining >= 0
                                                ? `${formatMoney(item.remaining)} remaining`
                                                : `${formatMoney(
                                                    Math.abs(item.remaining),
                                                )} over budget`}
                                        </p>
                                    </div>

                                    {/* OVER-BUDGET WARNING */}
                                    {isOverBudget && (
                                        <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
                                            You&apos;ve exceeded this category&apos;s
                                            monthly budget.
                                        </p>
                                    )}

                                    {/* EDIT AND DELETE ACTIONS */}
                                    <div className="mt-5 flex flex-wrap gap-3 border-t border-slate-100 pt-4">
                                        <Link
                                            href={`/budgets/${item.id}/edit`}
                                            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                                        >
                                            Edit budget
                                        </Link>

                                        <Link
                                            href={`/budgets/${item.id}/delete`}
                                            className="rounded-lg border border-rose-200 px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-50"
                                        >
                                            Delete budget
                                        </Link>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* FOOTNOTE */}
            <p className="mt-6 text-sm text-slate-500">
                Budgets track USD expenses for the selected month.
                Income and transfers are excluded. Spending in
                categories without a budget is not included in
                the summary totals.
            </p>
        </>
    );
}

export default function BudgetsPage({
                                        searchParams,
                                    }: BudgetsPageProps) {
    return (
        <main className="min-h-screen bg-[#f7f8fa] px-5 py-10 text-slate-900">
            <div className="mx-auto max-w-6xl">
                <Link
                    href="/"
                    className="text-sm font-semibold text-emerald-700 hover:text-emerald-800"
                >
                    ← Back to dashboard
                </Link>

                <div className="mt-6">
                    <h1 className="text-3xl font-bold tracking-tight">
                        Monthly Budgets
                    </h1>

                    <p className="mt-2 text-sm text-slate-500">
                        Plan your spending and stay on track
                        with category-based monthly budgets.
                    </p>
                </div>

                <Suspense
                    fallback={
                        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
                            Loading budgets...
                        </div>
                    }
                >
                    <BudgetsContent
                        searchParams={searchParams ?? Promise.resolve({})}
                    />
                </Suspense>
            </div>
        </main>
    );
}
