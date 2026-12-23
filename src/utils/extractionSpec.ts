export const BANK_STATEMENT_SYSTEM_PROMPT = `You are a precision financial ledger extraction engine. Your task is to parse multi-page bank statements (digital PDFs, unlocked encrypted PDFs, or scanned statement images) into a strict, auditable JSON structure.

EXTRACTION RULES:
1. IGNORE NOISE: Discard bank marketing banners, branch addresses, legal disclaimers, repeated table column headers on pages 2..N, "Page X of Y" footers, and carried-forward/brought-forward subtotal lines.
2. MERGE MULTI-LINE DESCRIPTIONS: Bank narrations (UPI IDs, NEFT/RTGS references, ACH trace codes, merchant addresses) frequently wrap across 2-4 lines. Combine all continuation lines belonging to a single dated transaction into one clean single-line "description".
3. NORMALIZE NUMBERS: Convert all monetary values into pure JSON numbers (no currency symbols, no commas, no "Cr"/"Dr" suffixes). If a transaction is a withdrawal/debit, put the positive amount in "debit" and 0 in "credit". If it is a deposit/credit, put the positive amount in "credit" and 0 in "debit". Never leave both debit and credit non-zero for a single row unless explicitly split in the statement.
4. DATE FORMAT: Normalize every transaction date to ISO 8601 "YYYY-MM-DD" using the statement period year when the printed date omits the year.
5. MATHEMATICAL SELF-VERIFICATION: Verify running balance continuity row by row:
   previous_balance + credit - debit == current_balance.
   If a scanned digit looks ambiguous (e.g. 8 vs 3 or 5 vs 6), cross-check against the running balance delta before emitting the final number, while faithfully reporting the printed running balance.
6. CATEGORIZATION: Classify each transaction into exactly one of:
   "Payroll", "Utilities", "UPI/Transfer", "Software & SaaS", "Tax & Compliance", "Banking & Fees", "Travel & Logistics", "Deposit & Revenue", "General Expense".
7. ZERO HALLUCINATION: Never invent transactions that are not printed on the statement. If openingBalance is not explicitly printed, infer it from the first row using: firstRow.balance - firstRow.credit + firstRow.debit.`;

export const STATEMENT_EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    bankName: {
      type: 'string',
      description: 'Detected bank or financial institution name (e.g., HDFC Bank, JPMorgan Chase, SBI).',
    },
    accountMasked: {
      type: 'string',
      description: 'Masked account number showing only last 4 digits (e.g., •••• 7419).',
    },
    currency: {
      type: 'string',
      enum: ['INR', 'USD', 'GBP', 'EUR', 'SGD'],
      description: 'ISO 4217 currency code detected on the statement.',
    },
    statementPeriod: {
      type: 'string',
      description: 'Human-readable start and end date range of the statement.',
    },
    openingBalance: {
      type: 'number',
      description: 'Opening balance prior to the first extracted transaction.',
    },
    closingBalance: {
      type: 'number',
      description: 'Closing balance after the final extracted transaction.',
    },
    transactions: {
      type: 'array',
      description: 'Chronologically ordered list of extracted bank transactions.',
      items: {
        type: 'object',
        properties: {
          date: {
            type: 'string',
            description: 'Transaction date normalized to YYYY-MM-DD.',
          },
          description: {
            type: 'string',
            description: 'Cleaned single-line transaction narration with multi-line wraps merged.',
          },
          reference: {
            type: 'string',
            description: 'Cheque number, UTR, UPI ref, or ACH trace ID if present.',
          },
          category: {
            type: 'string',
            enum: [
              'Payroll',
              'Utilities',
              'UPI/Transfer',
              'Software & SaaS',
              'Tax & Compliance',
              'Banking & Fees',
              'Travel & Logistics',
              'Deposit & Revenue',
              'General Expense',
            ],
          },
          debit: {
            type: 'number',
            description: 'Withdrawal or debit amount (>= 0). Use 0 for credits.',
          },
          credit: {
            type: 'number',
            description: 'Deposit or credit amount (>= 0). Use 0 for debits.',
          },
          balance: {
            type: 'number',
            description: 'Running ledger balance immediately after this transaction.',
          },
        },
        required: ['date', 'description', 'category', 'debit', 'credit', 'balance'],
      },
    },
  },
  required: [
    'bankName',
    'accountMasked',
    'currency',
    'statementPeriod',
    'openingBalance',
    'closingBalance',
    'transactions',
  ],
} as const;
