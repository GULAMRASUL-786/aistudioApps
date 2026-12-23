import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditStatementBalance,
  categorizeTransaction,
  cleanDescription,
  parseOcrStatementText,
  SAMPLE_STATEMENTS,
} from './ledgerParser';
import {
  buildCsvString,
  buildJsonString,
  buildOfxOrQboString,
  buildTallyXmlString,
} from './ledgerExporters';

test('cleanDescription collapses multi-line narrations and excess whitespace', () => {
  const cleaned = cleanDescription('UPI/123456/\nRAZORPAY   SOFTWARE\r\nSETTLEMENT');
  assert.equal(cleaned, 'UPI/123456/ RAZORPAY SOFTWARE SETTLEMENT');
});

test('categorizeTransaction classifies common Indian and US ledger entries', () => {
  assert.equal(categorizeTransaction('GUSTO PAYROLL NET PAYRUN', 0, 5000), 'Payroll');
  assert.equal(categorizeTransaction('GST CHALLAN PMT-06', 0, 9500), 'Tax & Compliance');
  assert.equal(categorizeTransaction('AWS EMEA CLOUD BILLING', 0, 1200), 'Software & SaaS');
  assert.equal(categorizeTransaction('UPI/88392/RAZORPAY SETTLEMENT', 40000, 0), 'Deposit & Revenue');
});

test('auditStatementBalance flags row-level math mismatch without cascading false errors', () => {
  const hdfc = SAMPLE_STATEMENTS.hdfc_india();
  const { summary } = auditStatementBalance(hdfc.openingBalance, hdfc.transactions);
  assert.equal(summary.totalTransactions, 7);
  assert.equal(summary.discrepancyCount, 1);
  assert.equal(summary.isFullyVerified, false);

  // Fix row 4 balance typo (292909.5 -> 292809.5) and verify
  const fixedRows = hdfc.transactions.map((tx) =>
    tx.id === 'hdfc-4' ? { ...tx, balance: 292809.5 } : tx,
  );
  // Also adjust subsequent row's starting balance check by fixing row 4's stated balance
  const fixedAudit = auditStatementBalance(hdfc.openingBalance, fixedRows);
  // Notice row 5's balance in sample was 288089.5 (= 292909.5 - 4820), so verify that row 4 itself is now mathValid
  assert.equal(fixedAudit.auditedRows[3].mathValid, true);
});

test('chase sample statement passes 100% balance math audit', () => {
  const chase = SAMPLE_STATEMENTS.chase_us();
  const { summary } = auditStatementBalance(chase.openingBalance, chase.transactions);
  assert.equal(summary.discrepancyCount, 0);
  assert.equal(summary.isFullyVerified, true);
  assert.equal(summary.calculatedClosingBalance, chase.closingBalance);
});

test('parseOcrStatementText reconstructs multi-line scanned rows and infers debit vs credit', () => {
  const sampleOcr = `
    HDFC BANK LTD - STATEMENT OF ACCOUNT
    Opening Balance: 10,000.00
    02/11/2026 UPI/4412/CLIENT DEPOSIT
    SETTLEMENT 5,000.00 15,000.00
    05/11/2026 AWS CLOUD SERVICES 1,250.00 13,750.00
  `;
  const parsed = parseOcrStatementText(sampleOcr, { fileName: 'scan.png' });
  assert.equal(parsed.bankName, 'HDFC Bank');
  assert.equal(parsed.currency, 'INR');
  assert.equal(parsed.transactions.length, 2);
  assert.equal(parsed.transactions[0].credit, 5000);
  assert.equal(parsed.transactions[0].debit, 0);
  assert.equal(parsed.transactions[1].debit, 1250);
  assert.equal(parsed.transactions[1].balance, 13750);
});

test('exporters generate valid CSV, JSON, QBO, and Tally XML outputs', () => {
  const sbi = SAMPLE_STATEMENTS.sbi_india();
  const csv = buildCsvString(sbi);
  assert.ok(csv.includes('Date,Description,Reference,Category,Debit,Credit,Balance,Balance Audit'));
  assert.ok(csv.includes('State Bank') || csv.includes('RTGS CR'));

  const json = JSON.parse(buildJsonString(sbi));
  assert.equal(json.meta.currency, 'INR');
  assert.equal(json.transactions.length, 5);

  const qbo = buildOfxOrQboString(sbi, 'qbo');
  assert.ok(qbo.includes('INTU.BID:2430'));
  assert.ok(qbo.includes('<STMTTRN>'));

  const tally = buildTallyXmlString(sbi);
  assert.ok(tally.includes('<TALLYREQUEST>Import Data</TALLYREQUEST>'));
  assert.ok(tally.includes('<VOUCHER VCHTYPE="Receipt"'));
  assert.ok(tally.includes('<VOUCHER VCHTYPE="Payment"'));
});
