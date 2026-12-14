import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/require-user";
import ImportForm from "./ImportForm";

async function ImportContent() {
    await connection();

    const userId = await requireUser();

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
            type: true,
            currency: true,
        },
    });

    if (accounts.length === 0) {
        return (
            <div className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-6">
                <h2 className="font-bold text-amber-900">
                    Create an account first
                </h2>

                <p className="mt-2 text-sm leading-6 text-amber-800">
                    You need at least one financial account before
                    importing a bank statement.
                </p>

                <Link
                    href="/accounts/new"
                    className="mt-5 inline-flex rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700"
                >
                    + Create account
                </Link>
            </div>
        );
    }

    return <ImportForm accounts={accounts} />;
}

export default function ImportPage() {
    return (
        <main className="min-h-screen bg-[#f7f8fa] px-5 py-10 text-slate-900">
            <div className="mx-auto max-w-5xl">
                <Link
                    href="/transactions"
                    className="text-sm font-semibold text-emerald-700 hover:text-emerald-800"
                >
                    ← Back to transactions
                </Link>

                <div className="mt-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                    <div>
                        <h1 className="text-3xl font-bold tracking-tight">
                            Import bank statement
                        </h1>

                        <p className="mt-2 text-sm leading-6 text-slate-500">
                            Upload a CSV bank statement, review extracted
                            transactions and confirm your import.
                        </p>
                    </div>

                    <Link
                        href="/transactions/import/history"
                        className="inline-flex w-fit items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white px-5 py-3 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50"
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
                            <path d="M3 12a9 9 0 1 0 9-9 9 9 0 0 0-6.7 3L3 9" />
                            <path d="M3 3v6h6" />
                            <path d="M12 7v5l4 2" />
                        </svg>

                        Import history
                    </Link>
                </div>

                <div className="mt-8">
                    <Suspense
                        fallback={
                            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
                                Loading accounts...
                            </div>
                        }
                    >
                        <ImportContent />
                    </Suspense>
                </div>

                <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
                    <h2 className="text-sm font-semibold text-slate-900">
                        Your data and privacy
                    </h2>

                    <p className="mt-2 text-sm leading-6 text-slate-500">
                        Spendwise does not permanently store your original
                        CSV files. You can manage and delete previously
                        imported statements from your import history.
                    </p>
                </div>
            </div>
        </main>
    );
}
