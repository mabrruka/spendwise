import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Prisma, TransactionType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/require-user";

type FilterParams = {
    search?: string;
    type?: string;
    account?: string;
};

type PageProps = {
    searchParams: Promise<FilterParams>;
};

type CurrencyTotals = {
    income: Prisma.Decimal;
    expenses: Prisma.Decimal;
    refunds: Prisma.Decimal;
};

const TYPE_STYLES = {
    INCOME: {
        label: "Income",
        abbreviation: "IN",
        badge: "bg-emerald-50 text-emerald-700",
        amount: "text-emerald-700",
        sign: "+",
    },
    EXPENSE: {
        label: "Expense",
        abbreviation: "EX",
        badge: "bg-red-50 text-red-700",
        amount: "text-red-700",
        sign: "-",
    },
    REFUND: {
        label: "Refund",
        abbreviation: "RF",
        badge: "bg-sky-50 text-sky-700",
        amount: "text-sky-700",
        sign: "+",
    },
    TRANSFER: {
        label: "Transfer",
        abbreviation: "TR",
        badge: "bg-slate-100 text-slate-600",
        amount: "text-slate-600",
        sign: "",
    },
} satisfies Record<
    TransactionType,
    {
        label: string;
        abbreviation: string;
        badge: string;
        amount: string;
        sign: string;
    }
>;

function formatMoney(
    amount: number | string | Prisma.Decimal,
    currency = "USD",
) {
    return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency,
    }).format(Number(amount));
}

function formatDate(date: Date) {
    return new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
    }).format(date);
}

async function TransactionsContent({
                                       filters,
                                   }: {
    filters: FilterParams;
}) {
    await connection();

    const userId = await requireUser();

    const search = (filters.search ?? "").trim();
    const type = filters.type ?? "ALL";
    const requestedAccountId = filters.account ?? "ALL";

    const validType =
        type === TransactionType.INCOME ||
        type === TransactionType.EXPENSE ||
        type === TransactionType.REFUND ||
        type === TransactionType.TRANSFER
            ? type
            : undefined;

    const accounts = await prisma.account.findMany({
        where: {
            userId,
        },
        orderBy: {
            name: "asc",
        },
        select: {
            id: true,
            name: true,
            currency: true,
        },
    });

    const accountId = accounts.some(
        (account) => account.id === requestedAccountId,
    )
        ? requestedAccountId
        : "ALL";

    const where: Prisma.TransactionWhereInput = {
        userId,
        AND: [
            ...(search
                ? [
                    {
                        OR: [
                            {
                                title: {
                                    contains: search,
                                    mode: Prisma.QueryMode.insensitive,
                                },
                            },
                            {
                                category: {
                                    contains: search,
                                    mode: Prisma.QueryMode.insensitive,
                                },
                            },
                        ],
                    },
                ]
                : []),

            ...(validType
                ? [
                    {
                        type: validType,
                    },
                ]
                : []),

            ...(accountId !== "ALL"
                ? [
                    {
                        OR: [
                            {
                                accountId,
                            },
                            {
                                type: TransactionType.TRANSFER,
                                toAccountId: accountId,
                            },
                        ],
                    },
                ]
                : []),
        ],
    };

    const transactions = await prisma.transaction.findMany({
        where,
        orderBy: [
            { date: "desc" },
            { createdAt: "desc" },
        ],
        include: {
            account: {
                select: {
                    name: true,
                    currency: true,
                },
            },
            toAccount: {
                select: {
                    name: true,
                    currency: true,
                },
            },
        },
    });

    // Calculate financial totals separately for each currency.
    const totalsByCurrency = new Map<string, CurrencyTotals>();

    for (const transaction of transactions) {
        const currency = transaction.account.currency;

        const totals = totalsByCurrency.get(currency) ?? {
            income: new Prisma.Decimal(0),
            expenses: new Prisma.Decimal(0),
            refunds: new Prisma.Decimal(0),
        };

        switch (transaction.type) {
            case TransactionType.INCOME:
                totals.income = totals.income.plus(
                    transaction.amount,
                );
                break;

            case TransactionType.EXPENSE:
                totals.expenses = totals.expenses.plus(
                    transaction.amount,
                );
                break;

            case TransactionType.REFUND:
                totals.refunds = totals.refunds.plus(
                    transaction.amount,
                );
                break;

            case TransactionType.TRANSFER:
                // Transfers do not affect income,
                // expenses, or net cash flow.
                break;
        }

        totalsByCurrency.set(currency, totals);
    }

    const currencySummaries = Array.from(
        totalsByCurrency.entries(),
    ).sort(([first], [second]) =>
        first.localeCompare(second),
    );

    return (
        <>
            {/* TRANSACTION FILTERS */}
            <form
                action="/transactions"
                method="GET"
                className="mt-8 grid grid-cols-1 gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-4"
            >
                <div>
                    <label
                        htmlFor="search"
                        className="mb-2 block text-sm font-semibold text-slate-700"
                    >
                        Search
                    </label>

                    <input
                        id="search"
                        name="search"
                        type="search"
                        defaultValue={search}
                        placeholder="Title or category"
                        className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-emerald-500"
                    />
                </div>

                <div>
                    <label
                        htmlFor="type"
                        className="mb-2 block text-sm font-semibold text-slate-700"
                    >
                        Type
                    </label>

                    <select
                        id="type"
                        name="type"
                        defaultValue={validType ?? "ALL"}
                        className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none focus:border-emerald-500"
                    >
                        <option value="ALL">All types</option>
                        <option value="INCOME">Income</option>
                        <option value="EXPENSE">Expense</option>
                        <option value="REFUND">Refund</option>
                        <option value="TRANSFER">Transfer</option>
                    </select>
                </div>

                <div>
                    <label
                        htmlFor="account"
                        className="mb-2 block text-sm font-semibold text-slate-700"
                    >
                        Account
                    </label>

                    <select
                        id="account"
                        name="account"
                        defaultValue={accountId}
                        className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none focus:border-emerald-500"
                    >
                        <option value="ALL">All accounts</option>

                        {accounts.map((account) => (
                            <option
                                key={account.id}
                                value={account.id}
                            >
                                {account.name} ({account.currency})
                            </option>
                        ))}
                    </select>
                </div>

                <div className="flex items-end gap-2">
                    <button
                        type="submit"
                        className="flex-1 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700"
                    >
                        Apply filters
                    </button>

                    <Link
                        href="/transactions"
                        className="rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                    >
                        Clear
                    </Link>
                </div>
            </form>

            {/* MATCHING TRANSACTIONS */}
            <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
                <p className="text-sm text-slate-500">
                    Matching transactions
                </p>

                <p className="mt-2 text-2xl font-bold">
                    {transactions.length}
                </p>
            </div>

            {/* FINANCIAL SUMMARIES */}
            {currencySummaries.map(([currency, totals]) => {
                const netExpenses = totals.expenses.minus(
                    totals.refunds,
                );

                const netCashFlow = totals.income.minus(
                    netExpenses,
                );

                return (
                    <section
                        key={currency}
                        className="mt-6"
                    >
                        <div className="mb-3 flex items-center justify-between">
                            <h2 className="text-sm font-bold text-slate-700">
                                Filtered financial summary
                            </h2>

                            <span className="rounded-lg bg-slate-200 px-3 py-1 text-xs font-semibold text-slate-700">
                                {currency}
                            </span>
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                            {/* INCOME */}
                            <div className="rounded-2xl border border-slate-200 bg-white p-5">
                                <p className="text-sm text-slate-500">
                                    Income
                                </p>

                                <p className="mt-2 text-xl font-bold text-emerald-700">
                                    {formatMoney(
                                        totals.income,
                                        currency,
                                    )}
                                </p>
                            </div>

                            {/* GROSS EXPENSES */}
                            <div className="rounded-2xl border border-slate-200 bg-white p-5">
                                <p className="text-sm text-slate-500">
                                    Gross expenses
                                </p>

                                <p className="mt-2 text-xl font-bold text-red-700">
                                    {formatMoney(
                                        totals.expenses,
                                        currency,
                                    )}
                                </p>
                            </div>

                            {/* REFUNDS */}
                            <div className="rounded-2xl border border-slate-200 bg-white p-5">
                                <p className="text-sm text-slate-500">
                                    Refunds
                                </p>

                                <p className="mt-2 text-xl font-bold text-sky-700">
                                    {formatMoney(
                                        totals.refunds,
                                        currency,
                                    )}
                                </p>
                            </div>

                            {/* NET EXPENSES */}
                            <div className="rounded-2xl border border-slate-200 bg-white p-5">
                                <p className="text-sm text-slate-500">
                                    Net expenses
                                </p>

                                <p className="mt-2 text-xl font-bold text-slate-900">
                                    {formatMoney(
                                        netExpenses,
                                        currency,
                                    )}
                                </p>
                            </div>

                            {/* NET CASH FLOW */}
                            <div className="rounded-2xl border border-slate-200 bg-white p-5">
                                <p className="text-sm text-slate-500">
                                    Net cash flow
                                </p>

                                <p
                                    className={`mt-2 text-xl font-bold ${
                                        netCashFlow.gte(0)
                                            ? "text-emerald-700"
                                            : "text-red-700"
                                    }`}
                                >
                                    {formatMoney(
                                        netCashFlow,
                                        currency,
                                    )}
                                </p>
                            </div>
                        </div>
                    </section>
                );
            })}

            {currencySummaries.length > 0 && (
                <p className="mt-3 text-xs leading-5 text-slate-500">
                    Totals reflect the selected filters. Refunds reduce
                    expenses rather than increase ordinary income.
                    Transfers are excluded from net cash flow.
                    Different currencies are calculated separately.
                </p>
            )}

            {/* TRANSACTION HISTORY */}
            <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-100 px-6 py-5">
                    <h2 className="font-bold">
                        All transactions
                    </h2>

                    <p className="mt-1 text-sm text-slate-500">
                        Your transaction history, based on the selected filters
                    </p>
                </div>

                {transactions.length === 0 ? (
                    <div className="px-6 py-16 text-center">
                        <p className="font-semibold">
                            No matching transactions
                        </p>

                        <p className="mt-2 text-sm text-slate-500">
                            Try changing your search or clearing the filters.
                        </p>

                        <Link
                            href="/transactions"
                            className="mt-5 inline-block text-sm font-semibold text-emerald-700 hover:text-emerald-800"
                        >
                            Clear all filters
                        </Link>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[980px] text-left">
                            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                            <tr>
                                <th className="px-6 py-4 font-semibold">
                                    Transaction
                                </th>

                                <th className="px-6 py-4 font-semibold">
                                    Date
                                </th>

                                <th className="px-6 py-4 font-semibold">
                                    Category
                                </th>

                                <th className="px-6 py-4 font-semibold">
                                    Account
                                </th>

                                <th className="px-6 py-4 text-right font-semibold">
                                    Amount
                                </th>

                                <th className="px-6 py-4 text-right font-semibold">
                                    Actions
                                </th>
                            </tr>
                            </thead>

                            <tbody className="divide-y divide-slate-100">
                            {transactions.map((transaction) => {
                                const isTransfer =
                                    transaction.type ===
                                    TransactionType.TRANSFER;

                                const style =
                                    TYPE_STYLES[transaction.type];

                                const accountDisplay = isTransfer
                                    ? `${transaction.account.name} → ${
                                        transaction.toAccount?.name ??
                                        "Unknown destination"
                                    }`
                                    : transaction.account.name;

                                return (
                                    <tr
                                        key={transaction.id}
                                        className="transition hover:bg-slate-50"
                                    >
                                        <td className="px-6 py-4">
                                            <div className="flex items-center gap-3">
                                                <div
                                                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-bold ${style.badge}`}
                                                >
                                                    {style.abbreviation}
                                                </div>

                                                <div>
                                                    <p className="text-sm font-semibold">
                                                        {transaction.title}
                                                    </p>

                                                    <p className="mt-1 text-xs text-slate-500">
                                                        {style.label}
                                                    </p>

                                                    {transaction.statementImportId && (
                                                        <span className="mt-1 inline-block rounded-md bg-slate-100 px-2 py-1 text-[10px] font-medium text-slate-600">
                                                                CSV import
                                                            </span>
                                                    )}

                                                    {isTransfer && (
                                                        <p className="mt-1 text-xs text-slate-500">
                                                            {accountDisplay}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>
                                        </td>

                                        <td className="px-6 py-4 text-sm text-slate-600">
                                            {formatDate(
                                                transaction.date,
                                            )}
                                        </td>

                                        <td className="px-6 py-4 text-sm text-slate-600">
                                            {transaction.category}
                                        </td>

                                        <td className="px-6 py-4 text-sm text-slate-600">
                                            {accountDisplay}
                                        </td>

                                        <td
                                            className={`px-6 py-4 text-right text-sm font-semibold ${style.amount}`}
                                        >
                                            {style.sign}

                                            {formatMoney(
                                                transaction.amount,
                                                transaction.account.currency,
                                            )}
                                        </td>

                                        <td className="px-6 py-4 text-right">
                                            {isTransfer ? (
                                                <span className="text-xs text-slate-400">
                                                        Not editable
                                                    </span>
                                            ) : (
                                                <div className="flex items-center justify-end gap-2">
                                                    <Link
                                                        href={`/transactions/${transaction.id}/edit`}
                                                        className="inline-flex rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-emerald-700 transition hover:border-emerald-300 hover:bg-emerald-50"
                                                    >
                                                        Edit
                                                    </Link>

                                                    <Link
                                                        href={`/transactions/${transaction.id}/delete`}
                                                        className="inline-flex rounded-lg border border-red-200 px-4 py-2 text-xs font-semibold text-red-600 transition hover:border-red-300 hover:bg-red-50"
                                                    >
                                                        Delete
                                                    </Link>
                                                </div>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </>
    );
}

async function FilteredTransactions({
                                        searchParams,
                                    }: PageProps) {
    const filters = await searchParams;

    return <TransactionsContent filters={filters} />;
}

export default function TransactionsPage({
                                             searchParams,
                                         }: PageProps) {
    return (
        <main className="min-h-screen bg-[#f7f8fa] px-5 py-10 text-slate-900">
            <div className="mx-auto max-w-6xl">
                <Link
                    href="/dashboard"
                    className="text-sm font-semibold text-emerald-700 hover:text-emerald-800"
                >
                    ← Back to dashboard
                </Link>

                <div className="mt-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                    <div>
                        <h1 className="text-3xl font-bold tracking-tight">
                            Transactions
                        </h1>

                        <p className="mt-2 text-sm text-slate-500">
                            Search, filter, and manage your financial activity.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                        <Link
                            href="/transactions/import"
                            className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white px-5 py-3 text-sm font-semibold text-emerald-700 transition hover:border-emerald-400 hover:bg-emerald-50"
                        >
                            <svg
                                xmlns="http://www.w3.org/2000/svg"
                                width="18"
                                height="18"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                            >
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                <polyline points="17 8 12 3 7 8" />
                                <line x1="12" y1="3" x2="12" y2="15" />
                            </svg>
                            Import CSV
                        </Link>

                        <Link
                            href="/transactions/new"
                            className="inline-flex items-center justify-center rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700"
                        >
                            + Add transaction
                        </Link>
                    </div>
                </div>

                <Suspense
                    fallback={
                        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
                            Loading transactions...
                        </div>
                    }
                >
                    <FilteredTransactions
                        searchParams={searchParams}
                    />
                </Suspense>
            </div>
        </main>
    );
}