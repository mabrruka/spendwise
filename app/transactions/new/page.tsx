import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/require-user";
import { createTransaction } from "./actions";
import CategoryFields from "./CategoryFields";

async function TransactionForm() {
    // Ensure request-specific operations happen
    // after Next.js establishes a request context.
    await connection();

    const userId = await requireUser();

    const today = new Date()
        .toISOString()
        .slice(0, 10);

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

    const hasAccounts = accounts.length > 0;

    return (
        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">

            {!hasAccounts && (
                <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
                    <p className="text-sm font-semibold text-amber-800">
                        No accounts available
                    </p>

                    <p className="mt-2 text-sm text-amber-700">
                        You need to create an account
                        before adding a transaction.
                    </p>

                    <Link
                        href="/accounts/new"
                        className="mt-3 inline-block text-sm font-semibold text-emerald-700 hover:text-emerald-800"
                    >
                        + Create an account
                    </Link>
                </div>
            )}

            <form
                action={createTransaction}
                className="space-y-6"
            >
                {/* TRANSACTION TITLE */}
                <div>
                    <label
                        htmlFor="title"
                        className="mb-2 block text-sm font-semibold text-slate-700"
                    >
                        Transaction title
                    </label>

                    <input
                        id="title"
                        name="title"
                        type="text"
                        required
                        placeholder="e.g. Grocery shopping"
                        className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                    />
                </div>

                {/* TRANSACTION AMOUNT */}
                <div>
                    <label
                        htmlFor="amount"
                        className="mb-2 block text-sm font-semibold text-slate-700"
                    >
                        Amount
                    </label>

                    <input
                        id="amount"
                        name="amount"
                        type="number"
                        min="0.01"
                        max="999999999999.99"
                        step="0.01"
                        required
                        placeholder="0.00"
                        className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                    />

                    <p className="mt-2 text-xs text-slate-500">
                        Enter a positive amount in the
                        currency of your selected account.
                    </p>
                </div>

                {/* TRANSACTION TYPE AND CATEGORY */}
                <CategoryFields />

                {/* TRANSACTION DATE */}
                <div>
                    <label
                        htmlFor="date"
                        className="mb-2 block text-sm font-semibold text-slate-700"
                    >
                        Date
                    </label>

                    <input
                        id="date"
                        name="date"
                        type="date"
                        defaultValue={today}
                        required
                        className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                    />
                </div>

                {/* ACCOUNT SELECTION */}
                <div>
                    <label
                        htmlFor="accountId"
                        className="mb-2 block text-sm font-semibold text-slate-700"
                    >
                        Account
                    </label>

                    <select
                        id="accountId"
                        name="accountId"
                        defaultValue=""
                        required
                        disabled={!hasAccounts}
                        className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-100"
                    >
                        <option value="" disabled>
                            Select an account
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
                </div>

                {/* BALANCE EXPLANATION */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-sm font-semibold text-slate-700">
                        How transactions affect your balance
                    </p>

                    <div className="mt-3 space-y-2 text-sm leading-6 text-slate-500">
                        <p>
                            <span className="font-semibold text-rose-600">
                                Expense:
                            </span>{" "}
                            Decreases your selected
                            account balance.
                        </p>

                        <p>
                            <span className="font-semibold text-emerald-700">
                                Income:
                            </span>{" "}
                            Increases your selected
                            account balance.
                        </p>

                        <p>
                            <span className="font-semibold text-sky-700">
                                Refund:
                            </span>{" "}
                            Increases your account
                            balance and reduces net
                            expenses without being
                            counted as ordinary income.
                        </p>
                    </div>
                </div>

                {/* FORM ACTIONS */}
                <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-6">
                    <button
                        type="submit"
                        disabled={!hasAccounts}
                        className="flex-1 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                    >
                        Save transaction
                    </button>

                    <Link
                        href="/transactions"
                        className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-center text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                    >
                        Cancel
                    </Link>
                </div>
            </form>
        </div>
    );
}

export default function NewTransactionPage() {
    return (
        <main className="min-h-screen bg-[#f7f8fa] px-5 py-10 text-slate-900">
            <div className="mx-auto max-w-2xl">
                <Link
                    href="/transactions"
                    className="text-sm font-semibold text-emerald-700 hover:text-emerald-800"
                >
                    ← Back to transactions
                </Link>

                <div className="mt-6">
                    <h1 className="text-3xl font-bold tracking-tight">
                        New Transaction
                    </h1>

                    <p className="mt-2 text-sm leading-6 text-slate-500">
                        Record income, expenses, or refunds
                        in your Spendwise account.
                    </p>
                </div>

                <Suspense
                    fallback={
                        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
                            Loading transaction form...
                        </div>
                    }
                >
                    <TransactionForm />
                </Suspense>
            </div>
        </main>
    );
}