export type ExtractionEngine = 'hybrid_ai' | 'tesseract_ocr' | 'sample';

export type ExportFormat = 'xlsx' | 'csv' | 'tally_xml' | 'qbo' | 'ofx' | 'json';

export type PlanTier = 'free' | 'starter' | 'pro' | 'business' | 'payg';

export type TransactionCategory =
  | 'Payroll'
  | 'Utilities'
  | 'UPI/Transfer'
  | 'Software & SaaS'
  | 'Tax & Compliance'
  | 'Banking & Fees'
  | 'Travel & Logistics'
  | 'Deposit & Revenue'
  | 'General Expense';

export interface TransactionRow {
  id: string;
  date: string;
  description: string;
  reference?: string;
  category: TransactionCategory;
  debit: number;
  credit: number;
  balance: number;
  mathValid?: boolean;
  expectedBalance?: number;
  discrepancyDelta?: number;
  confidence?: number;
}

export interface ParsedStatement {
  id: string;
  fileName: string;
  bankName: string;
  accountMasked: string;
  currency: 'INR' | 'USD' | 'GBP' | 'EUR' | 'SGD';
  statementPeriod: string;
  openingBalance: number;
  closingBalance: number;
  pageCount: number;
  engineUsed: ExtractionEngine;
  processingMs: number;
  createdAtIso: string;
  expiresAtIso: string;
  transactions: TransactionRow[];
}

export interface AuditSummary {
  totalTransactions: number;
  totalDebits: number;
  totalCredits: number;
  calculatedClosingBalance: number;
  discrepancyCount: number;
  isFullyVerified: boolean;
  categoryTotals: Array<{ category: TransactionCategory; debit: number; credit: number; count: number }>;
}

export interface SupportedBankSpec {
  id: string;
  name: string;
  region: 'India' | 'United States' | 'United Kingdom & Europe' | 'APAC';
  accountTypes: string[];
  supportsPasswordPdf: boolean;
  supportsScannedOcr: boolean;
  layoutNotes: string;
  sampleId?: 'hdfc_india' | 'chase_us' | 'sbi_india';
}

export interface UserAccountDoc {
  uid: string;
  email: string;
  displayName: string;
  planTier: PlanTier;
  creditsRemaining: number;
  totalPagesConverted: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ConversionJobDoc {
  id: string;
  ownerId: string;
  fileName: string;
  bankName: string;
  engineUsed: ExtractionEngine;
  pageCount: number;
  transactionCount: number;
  mathDiscrepancies: number;
  exportFormat: string;
  status: 'completed' | 'purged';
  createdAtMs: number;
  expiresAtMs: number;
}

export interface ApiKeyDoc {
  id: string;
  ownerId: string;
  label: string;
  keyPrefix: string;
  keyHash: string;
  status: 'active' | 'revoked';
  createdAtMs: number;
}
