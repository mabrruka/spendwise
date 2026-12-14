import type {
    ParsedBankTransaction,
} from "./parse-bank-statement";

export type SuggestedTransactionType =
    | "INCOME"
    | "EXPENSE"
    | "REFUND"
    | "TRANSFER";

export type CategorizationConfidence =
    | "HIGH"
    | "MEDIUM"
    | "LOW";

export type CategorizationResult = {
    type: SuggestedTransactionType;
    category: string;
    confidence: CategorizationConfidence;
    reason: string;
};

export type CategorizedBankTransaction =
    ParsedBankTransaction & {
    suggestedType: SuggestedTransactionType;
    suggestedCategory: string;
    confidence: CategorizationConfidence;
    categorizationReason: string;
};

type CategoryRule = {
    category: string;
    keywords: string[];
};

const INCOME_RULES: CategoryRule[] = [
    {
        category: "Salary",
        keywords: [
            "salary",
            "payroll",
            "wages",
            "monthly pay",
            "maaş",
        ],
    },
    {
        category: "Freelance",
        keywords: [
            "freelance",
            "upwork",
            "fiverr",
            "consulting",
        ],
    },
    {
        category: "Business",
        keywords: [
            "business income",
            "invoice payment",
            "sales revenue",
        ],
    },
    {
        category: "Investments",
        keywords: [
            "dividend",
            "interest payment",
            "investment return",
        ],
    },
    {
        category: "Gifts",
        keywords: [
            "gift received",
            "birthday gift",
        ],
    },
];

const EXPENSE_RULES: CategoryRule[] = [
    {
        category: "Groceries",
        keywords: [
            "supermarket",
            "grocery",
            "groceries",
            "migros",
            "carrefour",
            "a101",
            "bim",
            "şok",
            "aldi",
            "lidl",
            "tesco",
            "walmart",
        ],
    },
    {
        category: "Shopping",
        keywords: [
            "amazon",
            "trendyol",
            "hepsiburada",
            "shopping",
            "clothing",
            "zara",
            "h&m",
            "ikea",
        ],
    },
    {
        category: "Food & Dining",
        keywords: [
            "restaurant",
            "cafe",
            "coffee",
            "starbucks",
            "mcdonald",
            "burger king",
            "pizza",
            "yemeksepeti",
            "dining",
        ],
    },
    {
        category: "Transportation",
        keywords: [
            "uber",
            "taxi",
            "fuel",
            "petrol",
            "shell",
            "parking",
            "metro",
            "istanbulkart",
            "transport",
        ],
    },
    {
        category: "Bills & Utilities",
        keywords: [
            "electricity",
            "water bill",
            "gas bill",
            "internet",
            "phone bill",
            "turkcell",
            "vodafone",
            "turk telekom",
            "utility",
        ],
    },
    {
        category: "Entertainment",
        keywords: [
            "netflix",
            "spotify",
            "disney",
            "cinema",
            "movie",
            "steam",
            "playstation",
            "entertainment",
        ],
    },
    {
        category: "Healthcare",
        keywords: [
            "hospital",
            "pharmacy",
            "doctor",
            "dentist",
            "medical",
            "eczane",
            "hastane",
        ],
    },
    {
        category: "Housing",
        keywords: [
            "rent",
            "mortgage",
            "apartment rent",
            "kira",
        ],
    },
];

const TRANSFER_KEYWORDS = [
    "internal transfer",
    "own account transfer",
    "transfer between accounts",
    "self transfer",
    "account to account",
    "transfer to own account",
    "transfer from own account",
    "virman",
];

const REFUND_KEYWORDS = [
    "refund",
    "reimbursement",
    "purchase reversal",
    "payment reversal",
    "money back",
    "iade",
];

function normalizeDescription(
    description: string,
): string {
    return description
        .toLowerCase()
        .normalize("NFKD")
        .replace(/\p{M}/gu, "")
        .replace(/ı/g, "i")
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function containsKeyword(
    description: string,
    keyword: string,
): boolean {
    const normalizedKeyword =
        normalizeDescription(keyword);

    return ` ${description} `.includes(
        ` ${normalizedKeyword} `,
    );
}

function findKeyword(
    description: string,
    keywords: string[],
): string | undefined {
    return keywords.find((keyword) =>
        containsKeyword(description, keyword),
    );
}

function findCategory(
    description: string,
    rules: CategoryRule[],
): {
    category: string;
    keyword: string;
} | null {
    for (const rule of rules) {
        const keyword = findKeyword(
            description,
            rule.keywords,
        );

        if (keyword) {
            return {
                category: rule.category,
                keyword,
            };
        }
    }

    return null;
}

export function categorizeTransaction(
    transaction: ParsedBankTransaction,
): CategorizationResult {
    const description = normalizeDescription(
        transaction.description,
    );

    // 1. Identify possible internal transfers.

    const transferKeyword = findKeyword(
        description,
        TRANSFER_KEYWORDS,
    );

    if (transferKeyword) {
        return {
            type: "TRANSFER",
            category: "Transfer",
            confidence: "MEDIUM",
            reason:
                `Possible internal transfer: "${transferKeyword}". ` +
                "The related account must be verified.",
        };
    }

    // 2. Identify possible refunds.

    const refundKeyword = findKeyword(
        description,
        REFUND_KEYWORDS,
    );

    if (
        transaction.direction === "CREDIT" &&
        refundKeyword
    ) {
        const matchedCategory = findCategory(
            description,
            EXPENSE_RULES,
        );

        return {
            type: "REFUND",
            category:
                matchedCategory?.category ??
                "Other Expense",
            confidence: "MEDIUM",
            reason: matchedCategory
                ? `Possible refund matched to "${matchedCategory.keyword}".`
                : "Possible refund detected; original expense category requires review.",
        };
    }

    // 3. Identify income categories.

    if (transaction.direction === "CREDIT") {
        const matchedCategory = findCategory(
            description,
            INCOME_RULES,
        );

        if (matchedCategory) {
            return {
                type: "INCOME",
                category: matchedCategory.category,
                confidence: "HIGH",
                reason:
                    `Matched income keyword: "${matchedCategory.keyword}".`,
            };
        }

        return {
            type: "INCOME",
            category: "Other Income",
            confidence: "LOW",
            reason:
                "No recognized income keyword. Manual review required.",
        };
    }

    // 4. Identify expense categories.

    const matchedCategory = findCategory(
        description,
        EXPENSE_RULES,
    );

    if (matchedCategory) {
        return {
            type: "EXPENSE",
            category: matchedCategory.category,
            confidence: "MEDIUM",
            reason:
                `Matched expense keyword: "${matchedCategory.keyword}".`,
        };
    }

    // 5. Fallback for unrecognized transactions.

    return {
        type: "EXPENSE",
        category: "Other Expense",
        confidence: "LOW",
        reason:
            "No recognized expense keyword. Manual review required.",
    };
}

export function categorizeBankTransactions(
    transactions: ParsedBankTransaction[],
): CategorizedBankTransaction[] {
    return transactions.map((transaction) => {
        const result =
            categorizeTransaction(transaction);

        return {
            ...transaction,
            suggestedType: result.type,
            suggestedCategory: result.category,
            confidence: result.confidence,
            categorizationReason: result.reason,
        };
    });
}