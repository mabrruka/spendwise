import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/require-user";
import { deleteStatementImport } from "../../actions";

type PageProps = {
    params: Promise<{ id: string }>;
};

async function DeleteStatementContent({ params }: PageProps) {
    await connection();

    const userId = await requireUser();
    const { id } = await params;

    const statement = await prisma.statementImport.findFirst({
        where: {
            id,
            userId,
        },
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

    if (!statement) {
        notFound();
    }

    return (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 text-red-600">
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                >
                    <path d="M3 6h18" />
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    <path d="M10 11v6" />
                    <path d="M14 11v6" />
                </svg>
            </div>

            <h1 className="mt-5 text-2xl font-bold text-slate-900">
                Delete imported statement?
            </h1>

            <p className="mt-2 text-sm leading-6 text-slate-500">
                This will permanently remove the statement and its
                exclusively associated imported transactions.
                Affected account balances will be adjusted automatically.
            </p>

            <div className="mt-6 space-y-4 rounded-xl bg-slate-50 p-5">
                <div>
                    <p className="text-xs font-semibold uppercase text-slate-500">
                        Statement
                    </p>

                    <p className="mt-1 break-all text-sm font-semibold">
                        {statement.originalFilename}
                    </p>
                </div>

                <div>
                    <p className="text-xs font-semibold uppercase text-slate-500">
                        Account
                    </p>

                    <p className="mt-1 text-sm font-semibold">
                        {statement.account.name} ({statement.account.currency})
                    </p>
                </div>

                <div>
                    <p className="text-xs font-semibold uppercase text-slate-500">
                        Originally imported rows
                    </p>

                    <p className="mt-1 text-sm font-semibold">
                        {statement.rowCount}
                    </p>
                </div>
            </div>

            <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-5">
                <h2 className="text-sm font-bold text-red-800">
                    Before you delete
                </h2>

                <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-red-700">
                    <li>
                        Imported income, expenses and refunds will be removed.
                    </li>

                    <li>
                        Account balances will be adjusted to reverse
                        deleted transactions.
                    </li>

                    <li>
                        Manually created transfers and transfers linked
                        to another statement will be preserved.
                    </li>

                    <li>
                        Your financial reports and budget totals will
                        reflect the remaining transactions.
                    </li>

                    <li>
                        You can import the same CSV again after deletion.
                    </li>
                </ul>
            </div>

            <form action={deleteStatementImport} className="mt-6">
                <input
                    type="hidden"
                    name="statementId"
                    value={statement.id}
                />

                <label
                    htmlFor="confirmation"
                    className="block text-sm font-semibold text-slate-700"
                >
                    Type DELETE to confirm
                </label>

                <input
                    id="confirmation"
                    name="confirmation"
                    type="text"
                    required
                    pattern="DELETE"
                    autoComplete="off"
                    placeholder="DELETE"
                    className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-red-500"
                />

                <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
                    <Link
                        href="/transactions/import/history"
                        className="rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                    >
                        Cancel
                    </Link>

                    <button
                        type="submit"
                        className="rounded-xl bg-red-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-red-700"
                    >
                        Delete statement
                    </button>
                </div>
            </form>
        </div>
    );
}

export default function DeleteStatementPage({ params }: PageProps) {
    return (
        <main className="min-h-screen bg-[#f7f8fa] px-5 py-10 text-slate-900">
            <div className="mx-auto max-w-2xl">
                <Link
                    href="/transactions/import/history"
                    className="text-sm font-semibold text-emerald-700 hover:text-emerald-800"
                >
                    ← Back to import history
                </Link>

                <Suspense
                    fallback={
                        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
                            Loading statement...
                        </div>
                    }
                >
                    <DeleteStatementContent params={params} />
                </Suspense>
            </div>
        </main>
    );
}
