
"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/require-user";

const EXPENSE_CATEGORIES = [
    "Groceries",
    "Shopping",
    "Food & Dining",
    "Transportation",
    "Bills & Utilities",
    "Entertainment",
    "Healthcare",
    "Housing",
    "Other Expense",
];

export async function createBudget(formData: FormData) {
    const userId = await requireUser();

    console.log(
        "App Prisma recurringBudget:",
        typeof prisma.recurringBudget,
    );

    const category = String(
        formData.get("category") ?? "",
    ).trim();

    const amountInput = String(
        formData.get("amount") ?? "",
    ).trim();

    const monthInput = String(
        formData.get("month") ?? "",
    ).trim();

    const repeatMonthly =
        formData.get("repeatMonthly") === "true";

    // Validate category.
    if (!EXPENSE_CATEGORIES.includes(category)) {
        throw new Error("Please select a valid expense category.");
    }

    // Validate amount.
    if (!/^\d+(\.\d{1,2})?$/.test(amountInput)) {
        throw new Error(
            "Enter a valid budget amount with up to two decimal places.",
        );
    }

    const amount = new Prisma.Decimal(amountInput);

    if (
        amount.lessThanOrEqualTo(0) ||
        amount.greaterThan("999999999999.99")
    ) {
        throw new Error(
            "Budget amount must be greater than zero and within the supported range.",
        );
    }

    // Validate month.
    const monthMatch = /^(\d{4})-(\d{2})$/.exec(monthInput);

    if (!monthMatch) {
        throw new Error("Please select a valid month.");
    }

    const year = Number(monthMatch[1]);
    const monthNumber = Number(monthMatch[2]);

    if (
        year < 2000 ||
        year > 2100 ||
        monthNumber < 1 ||
        monthNumber > 12
    ) {
        throw new Error("Please select a valid month.");
    }

    const month = new Date(
        Date.UTC(year, monthNumber - 1, 1),
    );

    try {
        await prisma.$transaction(async (tx) => {
            console.log(
                "Transaction recurringBudget:",
                typeof tx.recurringBudget,
            );

            // Create the budget for the selected month.
            await tx.budget.create({
                data: {
                    category,
                    amount,
                    month,
                    userId,
                },
            });

            // Save or reactivate the recurring rule if selected.
            if (repeatMonthly) {
                await tx.recurringBudget.upsert({
                    where: {
                        userId_category: {
                            userId,
                            category,
                        },
                    },
                    create: {
                        category,
                        amount,
                        startMonth: month,
                        isActive: true,
                        userId,
                    },
                    update: {
                        amount,
                        startMonth: month,
                        isActive: true,
                    },
                });
            }
        });
    } catch (error) {
        if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2002"
        ) {
            throw new Error(
                "A budget already exists for this category and month, or a conflicting recurring budget exists.",
            );
        }

        throw error;
    }

    revalidatePath("/budgets");
    revalidatePath("/dashboard");

    redirect(`/budgets?month=${monthInput}`);
}
