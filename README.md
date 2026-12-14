# Spendwise

Spendwise is a full-stack personal finance management and analysis application built with Next.js, TypeScript, Prisma, and PostgreSQL. It helps users manage financial accounts, track transactions, import bank statements, set budgets, and analyze financial activity. It also includes an AI-powered website help assistant.

Developed as an individual graduation project titled Personal Finance Analyzer.

## Features

- **User Authentication:** Registration, sign-in, sign-out, password hashing, and user-scoped financial records.
- **Financial Onboarding:** Configure financial goals, planned monthly income, preferred currency, and savings targets.
- **Financial Dashboard:** View account balances, recent transactions, monthly cash flow, and budget progress.
- **Account Management:** Create, view, edit, and delete financial accounts with multiple account types and currencies.
- **Transaction Management:** Record, edit, delete, search, and filter income, expenses, and refunds.
- **Money Transfers:** Transfer funds between accounts of the same currency using atomic database transactions and balance validation.
- **CSV Statement Import:** Upload bank statements, extract transactions, and review data before confirming an import.
- **Automatic Categorization:** Rule-based transaction classification with confidence indicators and editable categories.
- **Duplicate Prevention:** Detect identical statement uploads using SHA-256 file hashes and support matching existing transfers to avoid duplicate balance updates.
- **Import History:** View and delete imported statements and their associated financial records while accounting for shared transfer records.
- **Budget Management:** Create monthly category budgets, configure recurring budgets, and monitor spending after refunds.
- **Spending Analytics:** Analyze monthly income, gross expenses, refunds, net expenses, net cash flow, and category spending.
- **Financial Reports:** View financial summaries and trends across multiple reporting periods.
- **CSV Export:** Download monthly financial summaries and detailed transaction data.
- **AI Help Assistant:** Ask questions about Spendwise through a floating chatbot powered by OpenRouter and a PDF knowledge base.
- **Responsive Interface:** Responsive pages and components built with Tailwind CSS.

## Tech Stack

| Category | Technology |
| --- | --- |
| Framework | Next.js 16 (App Router) |
| Language | TypeScript |
| Frontend | React 19, Tailwind CSS 4 |
| Backend | Next.js Server Actions, Route Handlers |
| Database | PostgreSQL 17 |
| ORM | Prisma 6 |
| Authentication | Auth.js (NextAuth.js v5), bcryptjs |
| Validation | Zod |
| CSV Processing | csv-parse |
| PDF Text Extraction | pdf-parse 2.4.5 |
| AI Integration | OpenRouter API |
| Database Infrastructure | Docker, Docker Compose |
| Testing | Node.js test runner, TypeScript |

## Getting Started

### Prerequisites

- Node.js 24 recommended (development tested with Node.js 24.14.1)
- npm
- Docker and Docker Compose
- OpenRouter account and API key for the optional AI assistant

### Installation

1. Clone the repository:

   ```bash
   git clone https://github.com/YOUR_USERNAME/spendwise.git
   cd spendwise
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

3. Create a `.env` file in the project root:

   ```env
   DATABASE_URL="postgresql://USERNAME:PASSWORD@localhost:5432/spendwise?schema=public"
   AUTH_SECRET="YOUR_GENERATED_SECRET"
   OPENROUTER_API_KEY="YOUR_OPENROUTER_API_KEY"
   OPENROUTER_MODEL="openrouter/free"
   ```

   Generate an authentication secret using:

   ```bash
   openssl rand -base64 32
   ```

   Match the database credentials to your Docker configuration. Obtain an API key from [OpenRouter](https://openrouter.ai/settings/keys). The OpenRouter variables are only required for AI responses. Never commit environment files containing secrets.

4. Ensure the chatbot knowledge base is available at:

   ```text
   knowledge/spendwise-knowledge-base.pdf
   ```

5. Start PostgreSQL:

   ```bash
   docker compose up -d
   ```

6. Apply database migrations and generate Prisma Client:

   ```bash
   npx prisma migrate deploy
   npx prisma generate
   ```

7. Start the development server:

   ```bash
   npm run dev
   ```

8. Open [http://localhost:3000](http://localhost:3000), create an account, and complete financial onboarding.

## Bank Statement Import

Spendwise supports UTF-8, comma-separated CSV bank statements with the following column order:

```csv
Date,Description,Amount
2026-11-01,Monthly Salary,3000.00
2026-11-03,Supermarket,-120.00
2026-11-15,Amazon Refund,50.00
2026-11-20,Internal Transfer,-200.00
```

### Import Requirements

- Dates must use `YYYY-MM-DD` format.
- Amounts must be signed decimal numbers with up to two decimal places and no currency symbols or thousands separators.
- Positive amounts represent credits; negative amounts represent debits.
- Maximum file size: 5 MB.
- Maximum transaction count: 5,000 rows per statement.
- PDF, Excel, and image bank statements are not supported.

### Import Workflow

1. Open Transactions and select Import CSV.
2. Choose the financial account and upload the statement.
3. Review extracted dates, descriptions, amounts, and suggested classifications.
4. Correct transaction types and categories where necessary.
5. Resolve transfer rows by selecting the related account and creating or matching a transfer.
6. Confirm the import to save transactions and update balances.
7. Manage previous imports through Import History.

Identical files are detected using a user-scoped SHA-256 hash. Modified files or overlapping statements are not guaranteed to be detected as duplicates. Original uploaded CSV files are not permanently stored.

## Financial Calculations

Spendwise distinguishes four transaction types: income, expense, refund, and transfer.

| Metric | Calculation |
| --- | --- |
| Recorded income | Sum of income transactions |
| Gross expenses | Sum of expense transactions |
| Refunds | Sum of refund transactions |
| Net expenses | Gross expenses minus refunds |
| Net cash flow | Recorded income minus net expenses |

Transfers are excluded from income and expense calculations because they represent movement between accounts. Refunds reduce expenses in their corresponding categories. Net cash flow is not treated as total savings or total account balances. Planned savings targets are separate from actual financial results.

Accounts support multiple currencies. Analytics, reports, and report exports currently use USD transactions without automatic currency conversion.

## AI Help Assistant

The Spendwise AI assistant is available through a floating chat button for authenticated users. It answers questions about website functionality, including accounts, transactions, budgets, statement imports, reports, and privacy. It also supports greetings and general conversational responses.

The assistant extracts text from `knowledge/spendwise-knowledge-base.pdf` using `pdf-parse`. The extracted knowledge is cached on the server and supplied as context to the OpenRouter chat completion API.

```text
User question
    -> Chatbot interface
    -> Authenticated /api/chat endpoint
    -> PDF knowledge base and OpenRouter API
    -> AI-generated response
```

The default model is `openrouter/free`. Free model availability and usage limits depend on OpenRouter. The API key remains server-side.

The assistant does not query personal account balances or transaction records. User-entered chat messages are sent to OpenRouter, so users should not include sensitive financial information or credentials. Answers may be inaccurate and are not personalized financial advice.

Conversation messages are held temporarily in the interface. Each question is processed independently, and chat history is not stored in the database.

## Project Architecture

Spendwise uses the Next.js App Router with server-rendered pages, client components, Server Actions, Route Handlers, and Prisma for database access.

The following tree shows the main project directories and files rather than every individual route.

```text
spendwise/
├── app/
│   ├── api/
│   │   ├── auth/[...nextauth]/route.ts
│   │   ├── chat/route.ts
│   │   └── imports/
│   │       ├── preview/route.ts
│   │       ├── transfers/route.ts
│   │       └── confirm/route.ts
│   ├── accounts/
│   ├── analytics/
│   ├── budgets/
│   ├── dashboard/
│   ├── onboarding/
│   ├── reports/
│   │   └── export/
│   │       └── transactions/
│   ├── signin/
│   ├── signout/
│   ├── signup/
│   ├── transactions/
│   │   ├── new/
│   │   └── import/
│   │       ├── ImportForm.tsx
│   │       ├── page.tsx
│   │       └── history/
│   ├── transfers/new/
│   ├── layout.tsx
│   └── page.tsx
├── components/
│   └── SpendwiseChatbot.tsx
├── knowledge/
│   └── spendwise-knowledge-base.pdf
├── lib/
│   ├── ai/
│   │   └── knowledge.ts
│   ├── imports/
│   │   ├── parse-bank-statement.ts
│   │   ├── categorize-transaction.ts
│   │   └── resolve-transfer.ts
│   ├── prisma.ts
│   └── require-user.ts
├── prisma/
│   ├── migrations/
│   └── schema.prisma
├── auth.ts
├── next.config.ts
├── package.json
└── README.md
```

### Application Layers

- **Presentation Layer:** Next.js pages and React components render the application interface.
- **Application Layer:** Server Actions and Route Handlers manage financial operations and request validation.
- **Authentication Layer:** Auth.js manages credentials-based authentication and sessions.
- **Statement Processing Layer:** CSV parsing, rule-based categorization, duplicate detection, and transfer resolution.
- **AI Integration Layer:** PDF text extraction and server-side OpenRouter requests.
- **Data Access Layer:** Prisma Client communicates with PostgreSQL.
- **Database Layer:** PostgreSQL stores user profiles, financial records, budgets, and import metadata.
- **Infrastructure Layer:** Docker provides the local database environment.

## Database Schema

The application uses eight Prisma models. The following table summarizes their responsibilities and principal fields. See `prisma/schema.prisma` for the complete schema.

| Model | Purpose | Principal Fields |
| --- | --- | --- |
| User | User identity and authentication | id, name, email, passwordHash |
| Account | Financial accounts and balances | id, name, type, currency, balance, userId |
| Transaction | Income, expenses, refunds, and transfers | id, title, amount, type, category, description, date, userId, accountId, toAccountId, statementImportId, sourceRowNumber |
| Budget | Monthly category spending limits | id, category, amount, month, userId |
| FinancialProfile | Financial onboarding and goals | id, primaryGoal, otherGoal, monthlyIncome, currency, savingsPercentage, monthlySavingsTarget, onboardingCompleted, userId |
| RecurringBudget | Recurring monthly budget rules | id, category, amount, startMonth, isActive, userId |
| StatementImport | Imported statement metadata and duplicate detection | id, originalFilename, fileHash, rowCount, createdAt, userId, accountId |
| StatementTransferLink | Links imported statement rows to transfer transactions | id, statementImportId, transactionId, sourceRowNumber, direction |

### Relationships and Constraints

- A user can own multiple accounts, transactions, budgets, recurring budgets, and statement imports.
- Each user can have one financial profile.
- Each transaction has a source account and may have a destination account for transfers.
- Imported transactions can reference their originating statement and row number.
- Transfer links allow statement rows to reference an existing transfer without creating another balance movement.
- Each user can have one budget per category per month and one recurring budget rule per category.
- Statement hashes are unique per user.
- Imported row references and transfer direction links have uniqueness constraints.
- Financial amounts use fixed-precision decimal database fields.

## API Endpoints

Spendwise primarily uses Server Actions for financial operations, with Route Handlers for authentication, statement imports, AI requests, and CSV exports.

| Endpoint | Method | Description |
| --- | --- | --- |
| `/api/auth/[...nextauth]` | GET / POST | Authentication handlers |
| `/api/imports/preview` | POST | Validate, parse, and categorize a CSV statement |
| `/api/imports/transfers` | POST | Find potential matching transfers |
| `/api/imports/confirm` | POST | Confirm reviewed transactions and update balances |
| `/api/chat` | POST | Generate a PDF-grounded AI help response |
| `/reports/export?period=6` | GET | Export monthly financial summaries as CSV |
| `/reports/export/transactions?period=6` | GET | Export detailed income, expense, and refund records as CSV |

Supported reporting periods are 3, 6, 12, and 24 months.

### Server Actions

| Module | Operations |
| --- | --- |
| Authentication | Sign up, sign in, and sign out |
| Onboarding | Save financial goals and preferences |
| Accounts | Create, edit, and delete accounts |
| Transactions | Create, edit, and delete income, expense, and refund records |
| Transfers | Transfer funds between accounts |
| Budgets | Create, edit, and delete monthly budgets; configure recurring budgets |
| Import History | Delete imported statements and adjust affected financial records |

## Security and Privacy

- Passwords are hashed using bcryptjs.
- Financial operations are scoped to authenticated users.
- Database transactions protect related balance updates.
- Statement uploads are validated and checked for identical-file duplicates.
- Original bank statement files are not permanently retained.
- Imported statements and associated data can be managed through Import History.
- OpenRouter credentials are stored in server-side environment variables.
- The AI assistant does not automatically send stored financial records to OpenRouter.

These measures are not a substitute for a production security audit. Bulk deletion of all financial data is not currently implemented.

## Testing and Evaluation

Automated tests cover CSV parsing, transaction categorization, and transfer resolution. During development, 90 tests passed across these modules.

A controlled evaluation using a synthetic 10-row bank statement produced the following results:

| Metric | Expected | Actual |
| --- | ---: | ---: |
| Extracted transactions | 10 | 10 |
| Income | $3,500.00 | $3,500.00 |
| Gross expenses | $440.00 | $440.00 |
| Refunds | $50.00 | $50.00 |
| Net expenses | $390.00 | $390.00 |
| Net cash flow | $3,110.00 | $3,110.00 |
| Source account balance change | $2,910.00 | $2,910.00 |

Monthly analytics were also checked against expected totals, including pre-existing transactions. The chatbot was manually tested with a greeting and a bank statement import question.

These results demonstrate correct behavior for the tested cases. They do not establish accuracy across real-world bank statements or all automatic category selections.

### Development Checks

```bash
npx next typegen
npx tsc --noEmit
npm run build
npm audit
```


