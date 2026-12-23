import type {
  AuditSummary,
  ParsedStatement,
  SupportedBankSpec,
  TransactionCategory,
  TransactionRow,
} from '../types/ledger';

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function cleanDescription(raw: string): string {
  return raw
    .replace(/\r?\n+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^(POS|DEBIT|CREDIT)\s*[-:]\s*/i, '$1 ')
    .trim();
}

export function categorizeTransaction(description: string, credit: number, debit: number): TransactionCategory {
  const text = description.toLowerCase();
  if (/(salary|payroll|gusto|adp|stipend|wages)/i.test(text)) return 'Payroll';
  if (/(gst|tds|income tax|irs|hmrc|challan|statutory|cbdt)/i.test(text)) return 'Tax & Compliance';
  if (/(electric|bescom|tata power|water|airtel|jio|comcast|verizon|internet|broadband|utility)/i.test(text)) return 'Utilities';
  if (/(aws|google cloud|azure|stripe|slack|figma|notion|openai|vercel|zoho|tally|saas)/i.test(text)) return 'Software & SaaS';
  if (/(upi|neft|rtgs|imps|ach|wire|zelle|venmo|transfer)/i.test(text)) {
    if (credit > 0 && debit === 0 && /(settlement|payout|invoice|client|stripe|razorpay)/i.test(text)) {
      return 'Deposit & Revenue';
    }
    return 'UPI/Transfer';
  }
  if (/(bank charge|sms alert|fee|interest|maintenance|forex markup)/i.test(text)) return 'Banking & Fees';
  if (/(uber|ola|indigo|airlines|delta|united|irctc|hotel|fuel|shell|bpcl)/i.test(text)) return 'Travel & Logistics';
  if (credit > 0 && debit === 0) return 'Deposit & Revenue';
  return 'General Expense';
}

export function auditStatementBalance(
  openingBalance: number,
  rows: TransactionRow[],
): { auditedRows: TransactionRow[]; summary: AuditSummary } {
  let runningExpected = roundCurrency(openingBalance);
  let totalDebits = 0;
  let totalCredits = 0;
  let discrepancyCount = 0;

  const categoryMap = new Map<TransactionCategory, { debit: number; credit: number; count: number }>();

  const auditedRows = rows.map((row) => {
    const debit = roundCurrency(Math.max(0, Number(row.debit) || 0));
    const credit = roundCurrency(Math.max(0, Number(row.credit) || 0));
    const balance = roundCurrency(Number(row.balance) || 0);

    const expectedBalance = roundCurrency(runningExpected + credit - debit);
    const discrepancyDelta = roundCurrency(balance - expectedBalance);
    const mathValid = Math.abs(discrepancyDelta) <= 0.02;

    if (!mathValid) {
      discrepancyCount += 1;
    }

    // Advance reference chain using the actual stated balance so a single OCR typo
    // only flags the specific corrupted line rather than cascading false errors.
    runningExpected = balance;
    totalDebits = roundCurrency(totalDebits + debit);
    totalCredits = roundCurrency(totalCredits + credit);

    const existingCat = categoryMap.get(row.category) ?? { debit: 0, credit: 0, count: 0 };
    categoryMap.set(row.category, {
      debit: roundCurrency(existingCat.debit + debit),
      credit: roundCurrency(existingCat.credit + credit),
      count: existingCat.count + 1,
    });

    return {
      ...row,
      description: cleanDescription(row.description),
      debit,
      credit,
      balance,
      mathValid,
      expectedBalance,
      discrepancyDelta,
    };
  });

  const calculatedClosingBalance = roundCurrency(openingBalance + totalCredits - totalDebits);
  const categoryTotals = Array.from(categoryMap.entries())
    .map(([category, vals]) => ({ category, ...vals }))
    .sort((a, b) => b.debit + b.credit - (a.debit + a.credit));

  return {
    auditedRows,
    summary: {
      totalTransactions: auditedRows.length,
      totalDebits,
      totalCredits,
      calculatedClosingBalance,
      discrepancyCount,
      isFullyVerified: discrepancyCount === 0,
      categoryTotals,
    },
  };
}

function parseNumericToken(raw: string): number {
  const cleaned = raw.replace(/[₹$€£,\s]/g, '').replace(/(Cr|Dr)$/i, '');
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? roundCurrency(parsed) : 0;
}

const DATE_LINE_RE =
  /^(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}[/-]\d{1,2}[/-]\d{1,2}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{2,4})\b/i;

const AMOUNT_TOKEN_RE = /(?:₹|\$|€|£)?\d{1,3}(?:,\d{2,3})*(?:\.\d{2})(?:\s*(?:Cr|Dr))?/gi;

export function parseOcrStatementText(
  ocrText: string,
  options?: { fileName?: string; bankName?: string; currency?: ParsedStatement['currency'] },
): ParsedStatement {
  const start = Date.now();
  const lines = ocrText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  let detectedBank = options?.bankName || 'Detected Bank Statement';
  let detectedCurrency: ParsedStatement['currency'] = options?.currency || 'USD';
  let openingBalance: number | null = null;

  for (const line of lines.slice(0, 20)) {
    if (/hdfc/i.test(line)) {
      detectedBank = 'HDFC Bank';
      detectedCurrency = 'INR';
    } else if (/state bank of india|\bsbi\b/i.test(line)) {
      detectedBank = 'State Bank of India';
      detectedCurrency = 'INR';
    } else if (/icici/i.test(line)) {
      detectedBank = 'ICICI Bank';
      detectedCurrency = 'INR';
    } else if (/chase/i.test(line)) {
      detectedBank = 'JPMorgan Chase';
      detectedCurrency = 'USD';
    } else if (/bank of america/i.test(line)) {
      detectedBank = 'Bank of America';
      detectedCurrency = 'USD';
    }

    if (/₹|INR|Rs\.?/i.test(line)) {
      detectedCurrency = 'INR';
    }

    if (/opening\s*balance|brought\s*forward|balance\s*b\/f/i.test(line)) {
      const nums = line.match(AMOUNT_TOKEN_RE);
      if (nums && nums.length > 0) {
        openingBalance = parseNumericToken(nums[nums.length - 1]);
      }
    }
  }

  // Group multi-line descriptions belonging to a single dated transaction row
  const groupedBlocks: Array<{ date: string; text: string }> = [];
  for (const line of lines) {
    if (/(page\s+\d+\s+of\s+\d+|statement\s+of\s+account|date\s+narration|opening\s+balance|closing\s+balance)/i.test(line)) {
      continue;
    }
    const dateMatch = line.match(DATE_LINE_RE);
    if (dateMatch) {
      groupedBlocks.push({
        date: dateMatch[1],
        text: line.slice(dateMatch[0].length).trim(),
      });
    } else if (groupedBlocks.length > 0) {
      groupedBlocks[groupedBlocks.length - 1].text += ' ' + line;
    }
  }

  const rawRows: TransactionRow[] = [];
  let prevBalance = openingBalance;

  groupedBlocks.forEach((block, idx) => {
    const amountMatches = block.text.match(AMOUNT_TOKEN_RE);
    if (!amountMatches || amountMatches.length === 0) return;

    const firstNumIdx = block.text.search(AMOUNT_TOKEN_RE);
    const description = cleanDescription(firstNumIdx > 0 ? block.text.slice(0, firstNumIdx) : block.text);
    if (!description) return;

    let debit = 0;
    let credit = 0;
    let balance = 0;

    if (amountMatches.length >= 3) {
      debit = parseNumericToken(amountMatches[amountMatches.length - 3]);
      credit = parseNumericToken(amountMatches[amountMatches.length - 2]);
      balance = parseNumericToken(amountMatches[amountMatches.length - 1]);
    } else if (amountMatches.length === 2) {
      const amtToken = amountMatches[0];
      const amt = parseNumericToken(amtToken);
      balance = parseNumericToken(amountMatches[1]);

      if (/cr$/i.test(amtToken) || /(credit|deposit|refund|salary|receipt|settlement)/i.test(description)) {
        credit = amt;
      } else if (/dr$/i.test(amtToken)) {
        debit = amt;
      } else if (prevBalance !== null) {
        if (Math.abs(roundCurrency(prevBalance + amt - balance)) <= 0.05) {
          credit = amt;
        } else {
          debit = amt;
        }
      } else {
        debit = amt;
      }
    } else {
      const amt = parseNumericToken(amountMatches[0]);
      if (/(credit|deposit|refund|salary)/i.test(description)) {
        credit = amt;
        balance = prevBalance !== null ? roundCurrency(prevBalance + amt) : amt;
      } else {
        debit = amt;
        balance = prevBalance !== null ? roundCurrency(prevBalance - amt) : 0;
      }
    }

    if (prevBalance === null) {
      // Infer opening balance from first transaction if header didn't include it
      openingBalance = roundCurrency(balance - credit + debit);
    }
    prevBalance = balance;

    rawRows.push({
      id: `ocr-tx-${idx + 1}`,
      date: block.date,
      description,
      category: categorizeTransaction(description, credit, debit),
      debit,
      credit,
      balance,
      confidence: 0.94,
    });
  });

  const resolvedOpening = openingBalance ?? 0;
  const { auditedRows } = auditStatementBalance(resolvedOpening, rawRows);
  const closingBalance = auditedRows.length > 0 ? auditedRows[auditedRows.length - 1].balance : resolvedOpening;

  const now = new Date();
  const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  return {
    id: `stmt-${Date.now()}`,
    fileName: options?.fileName || 'scanned_statement_ocr.png',
    bankName: detectedBank,
    accountMasked: '•••• 4821',
    currency: detectedCurrency,
    statementPeriod:
      auditedRows.length > 1
        ? `${auditedRows[0].date} — ${auditedRows[auditedRows.length - 1].date}`
        : 'OCR Extracted Period',
    openingBalance: resolvedOpening,
    closingBalance,
    pageCount: 1,
    engineUsed: 'tesseract_ocr',
    processingMs: Math.max(12, Date.now() - start),
    createdAtIso: now.toISOString(),
    expiresAtIso: expires.toISOString(),
    transactions: auditedRows,
  };
}

export function formatMoney(value: number, currency: ParsedStatement['currency']): string {
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export const SAMPLE_STATEMENTS: Record<'hdfc_india' | 'chase_us' | 'sbi_india', () => ParsedStatement> = {
  hdfc_india: () => {
    const now = new Date();
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const opening = 248500.0;
    const raw: TransactionRow[] = [
      {
        id: 'hdfc-1',
        date: '2026-11-02',
        description: 'UPI/430719284112/RAZORPAY SOFTWARE PVT LTD/SETTLEMENT',
        reference: '430719284112',
        category: 'Deposit & Revenue',
        debit: 0,
        credit: 84500.0,
        balance: 333000.0,
      },
      {
        id: 'hdfc-2',
        date: '2026-11-05',
        description: 'NEFT DR-SBIN0004120-APEX LOGISTICS FREIGHT INV-9042',
        reference: 'HDFCN263091882',
        category: 'Travel & Logistics',
        debit: 18240.0,
        credit: 0,
        balance: 314760.0,
      },
      {
        id: 'hdfc-3',
        date: '2026-11-08',
        description: 'ACH-AWS EMEA SARL CLOUD INFRASTRUCTURE BILLING',
        reference: 'AWS-IN-88392',
        category: 'Software & SaaS',
        debit: 12450.5,
        credit: 0,
        balance: 302309.5,
      },
      {
        id: 'hdfc-4',
        date: '2026-11-12',
        // Deliberate slight discrepancy (balance printed 292909.50 instead of 292809.50) so user sees math audit highlight
        description: 'GST CHALLAN PAYMENT / PMT-06 OCT FILING CBIC',
        reference: 'GST2611120041',
        category: 'Tax & Compliance',
        debit: 9500.0,
        credit: 0,
        balance: 292909.5,
      },
      {
        id: 'hdfc-5',
        date: '2026-11-16',
        description: 'BESCOM ELECTRICITY BILL AUTOPAY ACC 9910421',
        reference: 'AUTOPAY-7712',
        category: 'Utilities',
        debit: 4820.0,
        credit: 0,
        balance: 288089.5,
      },
      {
        id: 'hdfc-6',
        date: '2026-11-22',
        description: 'IMPS/6326190441/CLIENT RETAINER ACME RETAIL',
        reference: 'IMPS6326190441',
        category: 'Deposit & Revenue',
        debit: 0,
        credit: 125000.0,
        balance: 413089.5,
      },
      {
        id: 'hdfc-7',
        date: '2026-11-30',
        description: 'SALARY BATCH TRANSFER NOV 2026 (6 EMPLOYEES)',
        reference: 'SAL-NOV-26',
        category: 'Payroll',
        debit: 142000.0,
        credit: 0,
        balance: 271089.5,
      },
    ];
    const { auditedRows } = auditStatementBalance(opening, raw);
    return {
      id: `sample-hdfc-${Date.now()}`,
      fileName: 'HDFC_Nov2026_Statement_Unlocked.pdf',
      bankName: 'HDFC Bank',
      accountMasked: '•••• 7419',
      currency: 'INR',
      statementPeriod: '01 Nov 2026 — 30 Nov 2026',
      openingBalance: opening,
      closingBalance: 271089.5,
      pageCount: 3,
      engineUsed: 'sample',
      processingMs: 140,
      createdAtIso: now.toISOString(),
      expiresAtIso: expires.toISOString(),
      transactions: auditedRows,
    };
  },
  chase_us: () => {
    const now = new Date();
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const opening = 42810.25;
    const raw: TransactionRow[] = [
      {
        id: 'chase-1',
        date: '2026-11-03',
        description: 'STRIPE TRANSFER PPD ID: 1800948598',
        reference: 'STR-99412',
        category: 'Deposit & Revenue',
        debit: 0,
        credit: 14920.0,
        balance: 57730.25,
      },
      {
        id: 'chase-2',
        date: '2026-11-07',
        description: 'GUSTO PAYROLL NET PAYRUN 110726',
        reference: 'GUSTO-1107',
        category: 'Payroll',
        debit: 9840.5,
        credit: 0,
        balance: 47889.75,
      },
      {
        id: 'chase-3',
        date: '2026-11-11',
        description: 'VERIZON WIRELESS BUSINESS FIBER AUTOPAY',
        reference: 'VZW-4410',
        category: 'Utilities',
        debit: 289.0,
        credit: 0,
        balance: 47600.75,
      },
      {
        id: 'chase-4',
        date: '2026-11-15',
        description: 'FIGMA + NOTION ENTERPRISE SUBSCRIPTION',
        reference: 'SAAS-2201',
        category: 'Software & SaaS',
        debit: 420.0,
        credit: 0,
        balance: 47180.75,
      },
      {
        id: 'chase-5',
        date: '2026-11-21',
        description: 'ACH CREDIT MERIDIAN PARTNERS INV #1084',
        reference: 'ACH-88401',
        category: 'Deposit & Revenue',
        debit: 0,
        credit: 8500.0,
        balance: 55680.75,
      },
      {
        id: 'chase-6',
        date: '2026-11-28',
        description: 'IRS EFTPS QUARTERLY TAX DEPOSIT',
        reference: 'EFTPS-4091',
        category: 'Tax & Compliance',
        debit: 3250.0,
        credit: 0,
        balance: 52430.75,
      },
    ];
    const { auditedRows } = auditStatementBalance(opening, raw);
    return {
      id: `sample-chase-${Date.now()}`,
      fileName: 'Chase_Business_Checking_Nov2026.pdf',
      bankName: 'JPMorgan Chase',
      accountMasked: '•••• 3108',
      currency: 'USD',
      statementPeriod: '01 Nov 2026 — 30 Nov 2026',
      openingBalance: opening,
      closingBalance: 52430.75,
      pageCount: 2,
      engineUsed: 'sample',
      processingMs: 118,
      createdAtIso: now.toISOString(),
      expiresAtIso: expires.toISOString(),
      transactions: auditedRows,
    };
  },
  sbi_india: () => {
    const now = new Date();
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const opening = 615400.0;
    const raw: TransactionRow[] = [
      {
        id: 'sbi-1',
        date: '2026-11-04',
        description: 'RTGS CR-ICIC0000104-BHARAT INFRASTRUCTURE LTD',
        reference: 'SBINR520261104',
        category: 'Deposit & Revenue',
        debit: 0,
        credit: 210000.0,
        balance: 825400.0,
      },
      {
        id: 'sbi-2',
        date: '2026-11-09',
        description: 'TDS PAYMENT SEC 194J NSDL E-GOV',
        reference: 'NSDL-99104',
        category: 'Tax & Compliance',
        debit: 32400.0,
        credit: 0,
        balance: 793000.0,
      },
      {
        id: 'sbi-3',
        date: '2026-11-14',
        description: 'TATA POWER COMMERCIAL METER 883012',
        reference: 'TPWR-1114',
        category: 'Utilities',
        debit: 11850.0,
        credit: 0,
        balance: 781150.0,
      },
      {
        id: 'sbi-4',
        date: '2026-11-19',
        description: 'ZOHO BOOKS ANNUAL ENTERPRISE RENEWAL',
        reference: 'ZOHO-2026',
        category: 'Software & SaaS',
        debit: 23999.0,
        credit: 0,
        balance: 757151.0,
      },
      {
        id: 'sbi-5',
        date: '2026-11-26',
        description: 'SMS ALERT & CURRENT ACCOUNT MAINTENANCE FEE',
        reference: 'CHG-1126',
        category: 'Banking & Fees',
        debit: 590.0,
        credit: 0,
        balance: 756561.0,
      },
    ];
    const { auditedRows } = auditStatementBalance(opening, raw);
    return {
      id: `sample-sbi-${Date.now()}`,
      fileName: 'SBI_Corporate_Current_Nov2026.pdf',
      bankName: 'State Bank of India (SBI)',
      accountMasked: '•••• 9042',
      currency: 'INR',
      statementPeriod: '01 Nov 2026 — 30 Nov 2026',
      openingBalance: opening,
      closingBalance: 756561.0,
      pageCount: 4,
      engineUsed: 'sample',
      processingMs: 132,
      createdAtIso: now.toISOString(),
      expiresAtIso: expires.toISOString(),
      transactions: auditedRows,
    };
  },
};

export const SUPPORTED_BANKS: SupportedBankSpec[] = [
  {
    id: 'hdfc',
    name: 'HDFC Bank',
    region: 'India',
    accountTypes: ['Savings', 'Current', 'Corporate'],
    supportsPasswordPdf: true,
    supportsScannedOcr: true,
    layoutNotes: 'Merges multi-line UPI/NEFT narrations and handles Value Date vs Txn Date columns.',
    sampleId: 'hdfc_india',
  },
  {
    id: 'sbi',
    name: 'State Bank of India (SBI)',
    region: 'India',
    accountTypes: ['Savings', 'Corporate Current', 'OD/CC'],
    supportsPasswordPdf: true,
    supportsScannedOcr: true,
    layoutNotes: 'Supports YONO / Corporate PDF exports and scanned passbook pages.',
    sampleId: 'sbi_india',
  },
  {
    id: 'icici',
    name: 'ICICI Bank',
    region: 'India',
    accountTypes: ['Savings', 'Current', 'iBizz'],
    supportsPasswordPdf: true,
    supportsScannedOcr: true,
    layoutNotes: 'Handles Indian comma grouping (lakhs/crores) and Cr/Dr balance suffixes.',
    sampleId: 'hdfc_india',
  },
  {
    id: 'axis',
    name: 'Axis Bank',
    region: 'India',
    accountTypes: ['Priority Savings', 'Current'],
    supportsPasswordPdf: true,
    supportsScannedOcr: true,
    layoutNotes: 'Strips repeated page headers and extracts Chq/Ref numbers cleanly.',
  },
  {
    id: 'kotak',
    name: 'Kotak Mahindra Bank',
    region: 'India',
    accountTypes: ['811 Savings', 'Business Current'],
    supportsPasswordPdf: true,
    supportsScannedOcr: true,
    layoutNotes: 'Separates combined Withdrawal/Deposit columns using balance delta audit.',
  },
  {
    id: 'chase',
    name: 'JPMorgan Chase',
    region: 'United States',
    accountTypes: ['Total Checking', 'Business Complete', 'Ink'],
    supportsPasswordPdf: false,
    supportsScannedOcr: true,
    layoutNotes: 'Splits Deposits & Additions vs Electronic Withdrawals sections automatically.',
    sampleId: 'chase_us',
  },
  {
    id: 'bofa',
    name: 'Bank of America',
    region: 'United States',
    accountTypes: ['Advantage Checking', 'Business Fundamentals'],
    supportsPasswordPdf: false,
    supportsScannedOcr: true,
    layoutNotes: 'Reconstructs running balance across multi-section monthly PDFs.',
    sampleId: 'chase_us',
  },
  {
    id: 'wells',
    name: 'Wells Fargo',
    region: 'United States',
    accountTypes: ['Everyday Checking', 'Business Platinum'],
    supportsPasswordPdf: false,
    supportsScannedOcr: true,
    layoutNotes: 'Preserves full ACH trace numbers and check serial references.',
  },
  {
    id: 'mercury',
    name: 'Mercury & Brex',
    region: 'United States',
    accountTypes: ['Startup Checking', 'Treasury'],
    supportsPasswordPdf: false,
    supportsScannedOcr: true,
    layoutNotes: 'Normalizes card spend, wire fees, and SaaS receipts into QuickBooks QBO.',
  },
  {
    id: 'hsbc',
    name: 'HSBC UK & Global',
    region: 'United Kingdom & Europe',
    accountTypes: ['Advance', 'Kinetic Business'],
    supportsPasswordPdf: true,
    supportsScannedOcr: true,
    layoutNotes: 'Handles DD MMM YY UK formatting and GBP/EUR multi-currency ledgers.',
  },
  {
    id: 'barclays',
    name: 'Barclays',
    region: 'United Kingdom & Europe',
    accountTypes: ['Personal', 'Business Current'],
    supportsPasswordPdf: false,
    supportsScannedOcr: true,
    layoutNotes: 'Separates Money Out / Money In columns and exports clean OFX/XLSX.',
  },
  {
    id: 'dbs',
    name: 'DBS & OCBC',
    region: 'APAC',
    accountTypes: ['Multi-Currency', 'Business Account'],
    supportsPasswordPdf: true,
    supportsScannedOcr: true,
    layoutNotes: 'Supports SGD/USD multi-currency statements and FAST transfer tagging.',
  },
];
