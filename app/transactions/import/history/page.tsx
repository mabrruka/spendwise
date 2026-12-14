import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/require-user";

function formatDate(date: Date) {
    return new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    }).format(date);
}

async function ImportHistoryContent() {
    await connection();

    const userId = await requireUser();

    const imports = await prisma.statementImport.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        select: {
            id: true,
            originalFilename: true,
            rowCount: true,
            createdAt: true,
            account: {
                select: {
                    name: true,
                    currency: true,
                },
            },
        },
    });

    const totalRows = imports.reduce(
        (total, statement) => total + statement.rowCount,
        0,
    );

    return (
        <>
            <div className="mt-8 grid gap-4 sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-white p-6">
                    <p className="text-sm font-medium text-slate-500">
                        Imported statements
                    </p>

                    <p className="mt-2 text-3xl font-bold text-slate-900">
                        {imports.length}
                    </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-6">
                    <p className="text-sm font-medium text-slate-500">
                        Originally imported rows
                    </p>

                    <p className="mt-2 text-3xl font-bold text-emerald-700">
                        {totalRows}
                    </p>
                </div>
            </div>

            <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-100 px-6 py-5">
                    <h2 className="font-bold text-slate-900">
                        Statement history
                    </h2>

                    <p className="mt-1 text-sm text-slate-500">
                        View your previously imported bank statements.
                    </p>
                </div>

                {imports.length === 0 ? (
                    <div className="px-6 py-16 text-center">
                        <p className="font-semibold text-slate-900">
                            No imported statements
                        </p>

                        <p className="mt-2 text-sm text-slate-500">
                            Import your first CSV bank statement to get started.
                        </p>

                        <Link
                            href="/transactions/import"
                            className="mt-5 inline-flex rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700"
                        >
                            Import CSV
                        </Link>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[700px] text-left">
                            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                                <tr>
                                    <th className="px-6 py-4 font-semibold">
                                        Statement
                                    </th>

                                    <th className="px-6 py-4 font-semibold">
                                        Account
                                    </th>

                                    <th className="px-6 py-4 font-semibold">
                                        Imported on
                                    </th>

                                    <th className="px-6 py-4 text-right font-semibold">
                                        Rows
                                    </th>

                                    <th className="px-6 py-4 text-right font-semibold">
                                        Actions
                                    </th>
                                </tr>
                            </thead>

                            <tbody className="divide-y divide-slate-100">
                                {imports.map((statement) => (
                                    <tr
                                        key={statement.id}
                                        className="transition hover:bg-slate-50"
                                    >
                                        <td className="px-6 py-5">
                                            <div className="flex items-center gap-3">
                                                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-xs font-bold text-emerald-700">
                                                    CSV
                                                </div>

                                                <div>
                                                    <p className="break-all text-sm font-semibold text-slate-900">
                                                        {statement.originalFilename}
                                                    </p>

                                                    <p className="mt-1 text-xs text-slate-500">
                                                        Bank statement
                                                    </p>
                                                </div>
                                            </div>
                                        </td>

                                        <td className="px-6 py-5">
                                            <p className="text-sm font-medium text-slate-700">
                                                {statement.account.name}
                                            </p>

                                            <p className="mt-1 text-xs text-slate-500">
                                                {statement.account.currency}
                                            </p>
                                        </td>

                                        <td className="px-6 py-5 text-sm text-slate-600">
                                            {formatDate(statement.createdAt)}
                                        </td>

                                        <td className="px-6 py-5 text-right text-sm font-semibold text-slate-900">
                                            {statement.rowCount}
                                        </td>

                                        <td className="px-6 py-5 text-right">
                                            <Link
                                                href={`/transactions/import/history/${statement.id}/delete`}
                                                className="inline-flex rounded-lg border border-red-200 px-4 py-2 text-xs font-semibold text-red-600 transition hover:border-red-300 hover:bg-red-50"
                                            >
                                                Delete
                                            </Link>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
                <h3 className="text-sm font-semibold text-slate-900">
                    Your imported financial data
                </h3>

                <p className="mt-2 text-sm leading-6 text-slate-500">
                    Spendwise does not permanently store your original
                    CSV files. Only extracted transactions and statement
                    import information are retained.
                </p>
            </div>
        </>
    );
}

export default function ImportHistoryPage() {
    return (
        <main className="min-h-screen bg-[#f7f8fa] px-5 py-10 text-slate-900">
            <div className="mx-auto max-w-6xl">
                <Link
                    href="/transactions"
                    className="text-sm font-semibold text-emerald-700 hover:text-emerald-800"
                >
                    ← Back to transactions
                </Link>

                <div className="mt-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                    <div>
                        <h1 className="text-3xl font-bold tracking-tight">
                            Import history
                        </h1>

                        <p className="mt-2 text-sm text-slate-500">
                            View and manage your imported bank statements.
                        </p>
                    </div>

                    <Link
                        href="/transactions/import"
                        className="w-fit rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700"
                    >
                        + Import statement
                    </Link>
                </div>

                <Suspense
                    fallback={
                        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
                            Loading import history...
                        </div>
                    }
                >
                    <ImportHistoryContent />
                </Suspense>
            </div>
        </main>
    );
}
