import * as XLSX from 'xlsx';
import type { ExportFormat, ParsedStatement } from '../types/ledger';
import { auditStatementBalance } from './ledgerParser';

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toCompactDate(dateStr: string): string {
  const digits = dateStr.replace(/\D/g, '');
  if (digits.length === 8) {
    // Handle YYYYMMDD vs DDMMYYYY
    if (digits.startsWith('20') || digits.startsWith('19')) {
      return digits;
    }
    return `${digits.slice(4, 8)}${digits.slice(2, 4)}${digits.slice(0, 2)}`;
  }
  const parsed = new Date(dateStr);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}${m}${d}`;
  }
  return '20261101';
}

export function buildCsvString(statement: ParsedStatement): string {
  const headers = ['Date', 'Description', 'Reference', 'Category', 'Debit', 'Credit', 'Balance', 'Balance Audit'];
  const rows = statement.transactions.map((tx) => [
    escapeCsvCell(tx.date),
    escapeCsvCell(tx.description),
    escapeCsvCell(tx.reference || ''),
    escapeCsvCell(tx.category),
    tx.debit.toFixed(2),
    tx.credit.toFixed(2),
    tx.balance.toFixed(2),
    tx.mathValid === false ? `Mismatch (Expected ${tx.expectedBalance?.toFixed(2) ?? ''})` : 'Verified',
  ]);
  return '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

export function buildJsonString(statement: ParsedStatement): string {
  const { summary } = auditStatementBalance(statement.openingBalance, statement.transactions);
  return JSON.stringify(
    {
      meta: {
        fileName: statement.fileName,
        bankName: statement.bankName,
        accountMasked: statement.accountMasked,
        currency: statement.currency,
        statementPeriod: statement.statementPeriod,
        openingBalance: statement.openingBalance,
        closingBalance: statement.closingBalance,
        pageCount: statement.pageCount,
        engineUsed: statement.engineUsed,
        expiresAtIso: statement.expiresAtIso,
      },
      audit: summary,
      transactions: statement.transactions,
    },
    null,
    2,
  );
}

export function buildOfxOrQboString(statement: ParsedStatement, format: 'qbo' | 'ofx'): string {
  const dtServer = toCompactDate(statement.createdAtIso.slice(0, 10)) + '120000';
  const txBlocks = statement.transactions
    .map((tx, idx) => {
      const isCredit = tx.credit > 0 && tx.debit === 0;
      const amt = isCredit ? tx.credit.toFixed(2) : (-tx.debit).toFixed(2);
      const trnType = isCredit ? 'CREDIT' : 'DEBIT';
      const dtPosted = toCompactDate(tx.date) + '120000';
      const fitId = `${toCompactDate(tx.date)}-${idx + 1}`;
      return [
        '<STMTTRN>',
        `<TRNTYPE>${trnType}</TRNTYPE>`,
        `<DTPOSTED>${dtPosted}</DTPOSTED>`,
        `<TRNAMT>${amt}</TRNAMT>`,
        `<FITID>${fitId}</FITID>`,
        `<NAME>${escapeXml(tx.description.slice(0, 32))}</NAME>`,
        `<MEMO>${escapeXml(tx.description)}</MEMO>`,
        '</STMTTRN>',
      ].join('\n');
    })
    .join('\n');

  const header =
    format === 'qbo'
      ? 'OFXHEADER:100\nDATA:OFXSGML\nVERSION:102\nSECURITY:NONE\nENCODING:UTF-8\nCHARSET:1252\nCOMPRESSION:NONE\nOLDFILEUID:NONE\nNEWFILEUID:NONE\nINTU.BID:2430\n\n'
      : 'OFXHEADER:100\nDATA:OFXSGML\nVERSION:102\nSECURITY:NONE\nENCODING:UTF-8\nCHARSET:1252\nCOMPRESSION:NONE\nOLDFILEUID:NONE\nNEWFILEUID:NONE\n\n';

  return `${header}<OFX>
<SIGNONMSGSRSV1>
<SONRS>
<STATUS><CODE>0</CODE><SEVERITY>INFO</SEVERITY></STATUS>
<DTSERVER>${dtServer}</DTSERVER>
<LANGUAGE>ENG</LANGUAGE>
</SONRS>
</SIGNONMSGSRSV1>
<BANKMSGSRSV1>
<STMTTRNRS>
<TRNUID>1</TRNUID>
<STATUS><CODE>0</CODE><SEVERITY>INFO</SEVERITY></STATUS>
<STMTRS>
<CURDEF>${statement.currency}</CURDEF>
<BANKACCTFROM>
<BANKID>000000</BANKID>
<ACCTID>${escapeXml(statement.accountMasked.replace(/\s+/g, ''))}</ACCTID>
<ACCTTYPE>CHECKING</ACCTTYPE>
</BANKACCTFROM>
<BANKTRANLIST>
${txBlocks}
</BANKTRANLIST>
<LEDGERBAL>
<BALAMT>${statement.closingBalance.toFixed(2)}</BALAMT>
<DTASOF>${dtServer}</DTASOF>
</LEDGERBAL>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>`;
}

export function buildTallyXmlString(statement: ParsedStatement): string {
  const bankLedgerName = escapeXml(`${statement.bankName} Account`);
  const vouchers = statement.transactions
    .map((tx) => {
      const isReceipt = tx.credit > 0 && tx.debit === 0;
      const voucherType = isReceipt ? 'Receipt' : 'Payment';
      const amount = isReceipt ? tx.credit.toFixed(2) : tx.debit.toFixed(2);
      const compactDate = toCompactDate(tx.date);
      const partyLedger = escapeXml(tx.category);
      const narration = escapeXml(tx.description);
      return `<TALLYMESSAGE xmlns:UDF="TallyUDF">
  <VOUCHER VCHTYPE="${voucherType}" ACTION="Create">
    <DATE>${compactDate}</DATE>
    <VOUCHERTYPENAME>${voucherType}</VOUCHERTYPENAME>
    <NARRATION>${narration}</NARRATION>
    <ALLLEDGERENTRIES.LIST>
      <LEDGERNAME>${bankLedgerName}</LEDGERNAME>
      <ISDEEMEDPOSITIVE>${isReceipt ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>
      <AMOUNT>${isReceipt ? `-${amount}` : amount}</AMOUNT>
    </ALLLEDGERENTRIES.LIST>
    <ALLLEDGERENTRIES.LIST>
      <LEDGERNAME>${partyLedger}</LEDGERNAME>
      <ISDEEMEDPOSITIVE>${isReceipt ? 'No' : 'Yes'}</ISDEEMEDPOSITIVE>
      <AMOUNT>${isReceipt ? amount : `-${amount}`}</AMOUNT>
    </ALLLEDGERENTRIES.LIST>
  </VOUCHER>
</TALLYMESSAGE>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
      </REQUESTDESC>
      <REQUESTDATA>
${vouchers}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}

export function downloadStatementExport(statement: ParsedStatement, format: ExportFormat): string {
  const baseName = statement.fileName.replace(/\.[^.]+$/, '') || 'bank_statement';
  if (format === 'xlsx') {
    const { summary } = auditStatementBalance(statement.openingBalance, statement.transactions);
    const txSheetData = [
      ['Date', 'Description', 'Reference', 'Category', 'Debit', 'Credit', 'Balance', 'Balance Audit'],
      ...statement.transactions.map((tx) => [
        tx.date,
        tx.description,
        tx.reference || '',
        tx.category,
        tx.debit,
        tx.credit,
        tx.balance,
        tx.mathValid === false ? `Discrepancy (Expected ${tx.expectedBalance?.toFixed(2)})` : 'Verified',
      ]),
    ];

    const summarySheetData = [
      ['LedgerParse Conversion Summary', ''],
      ['Bank Institution', statement.bankName],
      ['Account', statement.accountMasked],
      ['Currency', statement.currency],
      ['Statement Period', statement.statementPeriod],
      ['Opening Balance', statement.openingBalance],
      ['Total Credits', summary.totalCredits],
      ['Total Debits', summary.totalDebits],
      ['Closing Balance', statement.closingBalance],
      ['Transactions Parsed', summary.totalTransactions],
      ['Math Discrepancies', summary.discrepancyCount],
      ['24h Auto-Delete Timestamp', statement.expiresAtIso],
    ];

    const categorySheetData = [
      ['Category', 'Count', 'Total Debits', 'Total Credits'],
      ...summary.categoryTotals.map((c) => [c.category, c.count, c.debit, c.credit]),
    ];

    const wb = XLSX.utils.book_new();
    const wsTx = XLSX.utils.aoa_to_sheet(txSheetData);
    wsTx['!cols'] = [
      { wch: 14 },
      { wch: 46 },
      { wch: 18 },
      { wch: 20 },
      { wch: 14 },
      { wch: 14 },
      { wch: 16 },
      { wch: 24 },
    ];
    XLSX.utils.book_append_sheet(wb, wsTx, 'Transactions');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summarySheetData), 'Audit Summary');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(categorySheetData), 'Categories');

    const outName = `${baseName}_ledgerparse.xlsx`;
    XLSX.writeFile(wb, outName);
    return outName;
  }

  let content = '';
  let mime = 'text/plain;charset=utf-8';
  let ext = 'txt';

  if (format === 'csv') {
    content = buildCsvString(statement);
    mime = 'text/csv;charset=utf-8';
    ext = 'csv';
  } else if (format === 'json') {
    content = buildJsonString(statement);
    mime = 'application/json;charset=utf-8';
    ext = 'json';
  } else if (format === 'tally_xml') {
    content = buildTallyXmlString(statement);
    mime = 'application/xml;charset=utf-8';
    ext = 'tally.xml';
  } else if (format === 'qbo') {
    content = buildOfxOrQboString(statement, 'qbo');
    mime = 'application/vnd.intu.qbo';
    ext = 'qbo';
  } else if (format === 'ofx') {
    content = buildOfxOrQboString(statement, 'ofx');
    mime = 'application/x-ofx';
    ext = 'ofx';
  }

  const outName = `${baseName}_ledgerparse.${ext}`;
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = outName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return outName;
}
