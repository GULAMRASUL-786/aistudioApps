import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  ExportFormat,
  ParsedStatement,
  TransactionCategory,
  TransactionRow,
} from '../types/ledger';
import { auditStatementBalance, formatMoney } from '../utils/ledgerParser';
import { downloadStatementExport } from '../utils/ledgerExporters';

interface ResultsWorkbenchProps {
  statement: ParsedStatement;
  onUpdateStatement: (updated: ParsedStatement) => void;
  onPurgeNow: () => void;
  onRecordExport: (format: ExportFormat) => void;
}

const CATEGORIES: TransactionCategory[] = [
  'Deposit & Revenue',
  'Payroll',
  'Software & SaaS',
  'Tax & Compliance',
  'Utilities',
  'UPI/Transfer',
  'Travel & Logistics',
  'Banking & Fees',
  'General Expense',
];

export function ResultsWorkbench({
  statement,
  onUpdateStatement,
  onPurgeNow,
  onRecordExport,
}: ResultsWorkbenchProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'flagged'>('all');
  const [lastExportMessage, setLastExportMessage] = useState<string | null>(null);
  const [countdownText, setCountdownText] = useState('23h 59m');

  const { auditedRows, summary } = useMemo(
    () => auditStatementBalance(statement.openingBalance, statement.transactions),
    [statement.openingBalance, statement.transactions],
  );

  useEffect(() => {
    const updateTimer = () => {
      const remainingMs = Math.max(0, new Date(statement.expiresAtIso).getTime() - Date.now());
      const hours = Math.floor(remainingMs / (1000 * 60 * 60));
      const mins = Math.floor((remainingMs % (1000 * 60 * 60)) / (1000 * 60));
      setCountdownText(`${hours}h ${String(mins).padStart(2, '0')}m`);
    };
    updateTimer();
    const timer = setInterval(updateTimer, 30000);
    return () => clearInterval(timer);
  }, [statement.expiresAtIso]);

  const filteredRows = useMemo(() => {
    return auditedRows.filter((row) => {
      if (filterMode === 'flagged' && row.mathValid !== false) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        return (
          row.description.toLowerCase().includes(q) ||
          row.category.toLowerCase().includes(q) ||
          row.date.toLowerCase().includes(q) ||
          (row.reference || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [auditedRows, filterMode, searchTerm]);

  const updateRowField = (
    rowId: string,
    field: keyof TransactionRow,
    value: string | number,
  ) => {
    const nextTransactions = statement.transactions.map((tx) => {
      if (tx.id !== rowId) return tx;
      if (field === 'debit' || field === 'credit' || field === 'balance') {
        const numeric = Number.parseFloat(String(value));
        return { ...tx, [field]: Number.isFinite(numeric) ? numeric : 0 };
      }
      return { ...tx, [field]: value };
    });
    const reAudited = auditStatementBalance(statement.openingBalance, nextTransactions);
    const nextClosing =
      reAudited.auditedRows.length > 0
        ? reAudited.auditedRows[reAudited.auditedRows.length - 1].balance
        : statement.openingBalance;
    onUpdateStatement({
      ...statement,
      closingBalance: nextClosing,
      transactions: reAudited.auditedRows,
    });
  };

  const handleDeleteRow = (rowId: string) => {
    const nextTransactions = statement.transactions.filter((tx) => tx.id !== rowId);
    const reAudited = auditStatementBalance(statement.openingBalance, nextTransactions);
    onUpdateStatement({
      ...statement,
      transactions: reAudited.auditedRows,
    });
  };

  const handleAddRow = () => {
    const lastBal =
      auditedRows.length > 0 ? auditedRows[auditedRows.length - 1].balance : statement.openingBalance;
    const newRow: TransactionRow = {
      id: `manual-${Date.now()}`,
      date: new Date().toISOString().slice(0, 10),
      description: 'New Ledger Adjustment',
      category: 'General Expense',
      debit: 0,
      credit: 0,
      balance: lastBal,
    };
    const reAudited = auditStatementBalance(statement.openingBalance, [...statement.transactions, newRow]);
    onUpdateStatement({
      ...statement,
      transactions: reAudited.auditedRows,
    });
  };

  const handleExport = (format: ExportFormat) => {
    const syncedStatement: ParsedStatement = {
      ...statement,
      transactions: auditedRows,
    };
    const fileName = downloadStatementExport(syncedStatement, format);
    setLastExportMessage(`Downloaded ${fileName}`);
    onRecordExport(format);
  };

  const engineLabel =
    statement.engineUsed === 'hybrid_ai'
      ? 'Hybrid Multimodal AI'
      : statement.engineUsed === 'tesseract_ocr'
        ? 'Tesseract Browser OCR'
        : 'Verified Sample Dataset';

  return (
    <section
      aria-label="Converted Statement Workbench"
      className="mt-8 bg-white border border-slate-200 rounded-xl overflow-hidden"
    >
      {/* Top Document Header & 24h Auto-Delete Action */}
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-slate-50/70">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-medium text-slate-800">{statement.bankName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{statement.accountMasked}</span>
            <span aria-hidden="true">·</span>
            <span>{statement.statementPeriod}</span>
            <span aria-hidden="true">·</span>
            <span>{statement.pageCount} {statement.pageCount === 1 ? 'page' : 'pages'}</span>
            <span aria-hidden="true">·</span>
            <span>{engineLabel}</span>
          </div>
          <h2 className="mt-1 text-lg font-semibold text-slate-900 truncate max-w-2xl">
            {statement.fileName}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-slate-600 font-mono whitespace-nowrap">
            Auto-deletes in {countdownText}
          </span>
          <button
            type="button"
            onClick={onPurgeNow}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 bg-white border border-rose-200 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Purge Now
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 border-b border-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Opening Balance</div>
          <div className="mt-1 text-base font-semibold font-mono text-slate-900 tabular-nums">
            {formatMoney(statement.openingBalance, statement.currency)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Total Credits</div>
          <div className="mt-1 text-base font-semibold font-mono text-emerald-700 tabular-nums">
            +{formatMoney(summary.totalCredits, statement.currency)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Total Debits</div>
          <div className="mt-1 text-base font-semibold font-mono text-slate-900 tabular-nums">
            -{formatMoney(summary.totalDebits, statement.currency)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Closing Balance</div>
          <div className="mt-1 text-base font-semibold font-mono text-slate-900 tabular-nums">
            {formatMoney(statement.closingBalance, statement.currency)}
          </div>
        </div>
        <div className="p-4 col-span-2 lg:col-span-1">
          <div className="text-xs text-slate-500">Running Balance Audit</div>
          <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold">
            {summary.isFullyVerified ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="text-emerald-700">100% Verified</span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="text-amber-700">
                  {summary.discrepancyCount} {summary.discrepancyCount === 1 ? 'Discrepancy' : 'Discrepancies'}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Export & Filter Toolbar */}
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter description, category, ref..."
              aria-label="Filter transactions"
              className="pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-700 w-64"
            />
          </div>

          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                filterMode === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Rows ({auditedRows.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('flagged')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                filterMode === 'flagged'
                  ? 'bg-white text-amber-800 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Flagged ({summary.discrepancyCount})
            </button>
          </div>

          <button
            type="button"
            onClick={handleAddRow}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Row
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('tally_xml')}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            Tally XML
          </button>
          <button
            type="button"
            onClick={() => handleExport('qbo')}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            QuickBooks (.qbo)
          </button>
          <button
            type="button"
            onClick={() => handleExport('ofx')}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            OFX
          </button>
          <button
            type="button"
            onClick={() => handleExport('json')}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            JSON
          </button>
        </div>
      </div>

      {lastExportMessage && (
        <div className="px-6 py-2 bg-teal-50 border-b border-teal-100 text-xs font-medium text-teal-900 flex items-center justify-between">
          <span>{lastExportMessage}</span>
          <button
            type="button"
            onClick={() => setLastExportMessage(null)}
            className="text-teal-700 hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {!summary.isFullyVerified && (
        <div className="px-6 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            {summary.discrepancyCount} row(s) flagged where{' '}
            <span className="font-mono">Previous Balance + Credit - Debit ≠ Balance</span>. Edit any highlighted amount or balance directly below to reconcile before exporting.
          </span>
        </div>
      )}

      {/* High-Density Editable Ledger Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="py-2.5 px-3 whitespace-nowrap">Date</th>
              <th className="py-2.5 px-3 min-w-[360px]">Description</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Category</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">Debit</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">Credit</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">Balance</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Audit</th>
              <th className="py-2.5 px-2 text-center whitespace-nowrap">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 px-6 text-center text-sm text-slate-500">
                  No transactions match the current filter.
                </td>
              </tr>
            ) : (
              filteredRows.map((tx) => {
                const isFlagged = tx.mathValid === false;
                return (
                  <tr
                    key={tx.id}
                    className={
                      isFlagged
                        ? 'bg-amber-50/70 hover:bg-amber-50 transition-colors'
                        : 'hover:bg-slate-50/80 transition-colors'
                    }
                  >
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        aria-label={`Date for ${tx.description}`}
                        value={tx.date}
                        onChange={(e) => updateRowField(tx.id, 'date', e.target.value)}
                        className="w-24 font-mono text-xs bg-transparent border border-transparent hover:border-slate-200 focus:border-teal-700 focus:bg-white rounded px-1.5 py-1 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        aria-label={`Description for row ${tx.date}`}
                        value={tx.description}
                        onChange={(e) => updateRowField(tx.id, 'description', e.target.value)}
                        className="w-full text-xs text-slate-900 bg-transparent border border-transparent hover:border-slate-200 focus:border-teal-700 focus:bg-white rounded px-1.5 py-1 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <select
                        aria-label={`Category for ${tx.description}`}
                        value={tx.category}
                        onChange={(e) => updateRowField(tx.id, 'category', e.target.value)}
                        className="text-xs text-slate-700 bg-transparent border border-slate-200 rounded-md px-2 py-1 focus:outline-none focus:ring-1 focus:ring-teal-700"
                      >
                        {CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-3 text-right">
                      <input
                        type="number"
                        step="0.01"
                        aria-label={`Debit for ${tx.description}`}
                        value={tx.debit}
                        onChange={(e) => updateRowField(tx.id, 'debit', e.target.value)}
                        className="w-22 text-right font-mono text-xs text-slate-900 tabular-nums bg-transparent border border-transparent hover:border-slate-200 focus:border-teal-700 focus:bg-white rounded px-1.5 py-1 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-3 text-right">
                      <input
                        type="number"
                        step="0.01"
                        aria-label={`Credit for ${tx.description}`}
                        value={tx.credit}
                        onChange={(e) => updateRowField(tx.id, 'credit', e.target.value)}
                        className="w-22 text-right font-mono text-xs text-emerald-700 tabular-nums bg-transparent border border-transparent hover:border-slate-200 focus:border-teal-700 focus:bg-white rounded px-1.5 py-1 focus:outline-none"
                      />
                    </td>
                    <td className="py-2 px-3 text-right">
                      <input
                        type="number"
                        step="0.01"
                        aria-label={`Balance for ${tx.description}`}
                        value={tx.balance}
                        onChange={(e) => updateRowField(tx.id, 'balance', e.target.value)}
                        className={`w-26 text-right font-mono text-xs font-medium tabular-nums rounded px-1.5 py-1 focus:outline-none ${
                          isFlagged
                            ? 'bg-white border border-amber-400 text-amber-900 focus:border-teal-700'
                            : 'bg-transparent border border-transparent hover:border-slate-200 focus:border-teal-700 focus:bg-white text-slate-900'
                        }`}
                      />
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {isFlagged ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          Expected {tx.expectedBalance?.toFixed(2)}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          Verified
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-center">
                      <button
                        type="button"
                        aria-label={`Delete row ${tx.description}`}
                        onClick={() => handleDeleteRow(tx.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
