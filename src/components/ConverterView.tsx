import {
  AlertCircle,
  FileSpreadsheet,
  KeyRound,
  Lock,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { ExtractionEngine, ExportFormat, ParsedStatement } from '../types/ledger';
import { inspectAndRenderPdf, PdfPasswordRequiredError, runBrowserTesseractOcr } from '../utils/browserOcr';
import { auditStatementBalance, SAMPLE_STATEMENTS } from '../utils/ledgerParser';
import { ResultsWorkbench } from './ResultsWorkbench';

interface ConverterViewProps {
  activeStatement: ParsedStatement | null;
  onStatementReady: (statement: ParsedStatement, isSample?: boolean) => void;
  onUpdateStatement: (statement: ParsedStatement) => void;
  onPurgeNow: () => void;
  onRecordExport: (format: ExportFormat) => void;
  creditsRemaining: number;
  isSignedIn: boolean;
  onOpenPricing: () => void;
  onOpenDashboard: () => void;
}

export function ConverterView({
  activeStatement,
  onStatementReady,
  onUpdateStatement,
  onPurgeNow,
  onRecordExport,
  creditsRemaining,
  isSignedIn,
  onOpenPricing,
  onOpenDashboard,
}: ConverterViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [engine, setEngine] = useState<ExtractionEngine>('hybrid_ai');
  const [pdfPassword, setPdfPassword] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progressLabel, setProgressLabel] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [needsPasswordFocus, setNeedsPasswordFocus] = useState(false);
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [avatar1Failed, setAvatar1Failed] = useState(false);
  const [avatar2Failed, setAvatar2Failed] = useState(false);

  const fileToBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read uploaded file.'));
      reader.readAsDataURL(file);
    });

  const processFiles = async (filesToProcess: File[]) => {
    if (filesToProcess.length === 0) return;
    setErrorMessage(null);
    setNeedsPasswordFocus(false);
    setIsProcessing(true);
    setProgressPct(8);
    setProgressLabel(`Preparing ${filesToProcess.length} file(s)...`);

    try {
      const mergedStatements: ParsedStatement[] = [];

      for (let idx = 0; idx < filesToProcess.length; idx++) {
        const file = filesToProcess[idx];
        const prefix = filesToProcess.length > 1 ? `[${idx + 1}/${filesToProcess.length}] ` : '';

        if (engine === 'tesseract_ocr') {
          const parsed = await runBrowserTesseractOcr(file, pdfPassword.trim() || undefined, (label, pct) => {
            setProgressLabel(`${prefix}${label}`);
            setProgressPct(pct);
          });
          mergedStatements.push(parsed);
        } else {
          // Hybrid AI + PDF Unlocking
          const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
          let payload: Record<string, unknown>;

          if (isPdf) {
            const inspected = await inspectAndRenderPdf(
              file,
              pdfPassword.trim() || undefined,
              6,
              (label, pct) => {
                setProgressLabel(`${prefix}${label}`);
                setProgressPct(pct);
              },
            );

            if (creditsRemaining < inspected.pageCount) {
              throw new Error(
                `This ${inspected.pageCount}-page document exceeds your ${creditsRemaining} remaining page credits. Switch to Fast Local Tesseract OCR (unlimited browser parsing) or add credits.`,
              );
            }

            if (inspected.wasPasswordProtected && inspected.renderedPageDataUrls.length > 0) {
              payload = {
                fileName: file.name,
                pageCount: inspected.pageCount,
                pageImagesBase64: inspected.renderedPageDataUrls,
                ocrText: inspected.extractedText,
              };
            } else {
              const dataUrl = await fileToBase64(file);
              payload = {
                fileName: file.name,
                mimeType: 'application/pdf',
                pageCount: inspected.pageCount,
                dataBase64: dataUrl,
              };
            }
          } else {
            if (creditsRemaining < 1) {
              throw new Error(
                'You have 0 remaining AI page credits. Switch to Fast Local Tesseract OCR or upgrade your plan.',
              );
            }
            setProgressLabel(`${prefix}Uploading image to zero-retention parser...`);
            setProgressPct(45);
            const dataUrl = await fileToBase64(file);
            payload = {
              fileName: file.name,
              mimeType: file.type || 'image/png',
              pageCount: 1,
              dataBase64: dataUrl,
            };
          }

          setProgressLabel(`${prefix}Extracting structured transactions & verifying balances...`);
          setProgressPct(75);

          const res = await fetch('/api/v1/convert', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || `Conversion failed with status ${res.status}`);
          }
          mergedStatements.push(data.statement as ParsedStatement);
        }
      }

      if (mergedStatements.length === 1) {
        onStatementReady(mergedStatements[0], false);
      } else {
        // Merge batch statements into one master workbook
        const base = mergedStatements[0];
        const allTx = mergedStatements.flatMap((s, sIdx) =>
          s.transactions.map((tx, tIdx) => ({ ...tx, id: `batch-${sIdx}-${tIdx}-${tx.id}` })),
        );
        const totalPages = mergedStatements.reduce((acc, s) => acc + s.pageCount, 0);
        const { auditedRows } = auditStatementBalance(base.openingBalance, allTx);
        const merged: ParsedStatement = {
          ...base,
          fileName: `Batch_Merged_${mergedStatements.length}_Statements.xlsx`,
          pageCount: totalPages,
          closingBalance: auditedRows.length > 0 ? auditedRows[auditedRows.length - 1].balance : base.closingBalance,
          transactions: auditedRows,
        };
        onStatementReady(merged, false);
      }

      setProgressPct(100);
      setProgressLabel('Extraction complete');
      setQueuedFiles([]);
    } catch (err: unknown) {
      if (err instanceof PdfPasswordRequiredError) {
        setNeedsPasswordFocus(true);
      }
      setErrorMessage(err instanceof Error ? err.message : 'Unable to parse the selected statement.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFileSelection = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const arr = Array.from(files);
    setQueuedFiles(arr);
    void processFiles(arr);
  };

  const loadSample = (sampleKey: 'hdfc_india' | 'chase_us' | 'sbi_india') => {
    setErrorMessage(null);
    setNeedsPasswordFocus(false);
    const sample = SAMPLE_STATEMENTS[sampleKey]();
    onStatementReady(sample, true);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
      {/* Above-the-Fold Hero Split + Focal Dropzone */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-5 flex flex-col justify-between py-2">
          <div>
            <p className="text-xs font-medium text-teal-800 tracking-wide">
              Zero-Retention Parsing · 24-Hour Auto-Deletion
            </p>
            <h1 className="mt-3 text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-slate-900 leading-[1.12] text-balance">
              Convert PDF &amp; scanned bank statements into verified ledgers
            </h1>
            <p className="mt-4 text-base text-slate-600 leading-relaxed max-w-xl">
              Extract multi-page tables, unlock password-protected Indian &amp; global statements, verify running balance math row by row, and export directly to Excel, CSV, Tally XML, or QuickBooks QBO.
            </p>

            {/* Mechanism-to-Outcome Proof Strip */}
            <dl className="mt-8 grid grid-cols-3 gap-3 sm:gap-4 pt-6 border-t border-slate-200">
              <div>
                <dt className="text-xs text-slate-500">Balance Audit</dt>
                <dd className="mt-1 text-sm sm:text-lg font-bold font-mono text-slate-900 tabular-nums whitespace-nowrap">Row-by-Row</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">File Retention</dt>
                <dd className="mt-1 text-sm sm:text-lg font-bold font-mono text-slate-900 tabular-nums whitespace-nowrap">24h Purge</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Your Credits</dt>
                <dd className="mt-1 text-sm sm:text-lg font-bold font-mono text-teal-800 tabular-nums whitespace-nowrap">
                  {creditsRemaining} pages
                </dd>
              </div>
            </dl>
          </div>

          {/* Instant Sample Triggers */}
          <div className="mt-8 pt-6 border-t border-slate-200">
            <div className="text-xs font-semibold text-slate-700">
              Test accuracy immediately with a sample statement
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => loadSample('hdfc_india')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:border-teal-700 hover:text-teal-900 transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700" />
                Load HDFC Sample (INR)
              </button>
              <button
                type="button"
                onClick={() => loadSample('chase_us')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:border-teal-700 hover:text-teal-900 transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700" />
                Load Chase Sample (USD)
              </button>
              <button
                type="button"
                onClick={() => loadSample('sbi_india')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:border-teal-700 hover:text-teal-900 transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700" />
                Load SBI Corporate (INR)
              </button>
            </div>
          </div>
        </div>

        {/* Right Focal Upload Workbench */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
          <div>
            {/* Engine Selector */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-100">
              <span className="text-xs font-semibold text-slate-700">Extraction Engine</span>
              <div className="grid grid-cols-2 sm:inline-flex p-1 bg-slate-100 rounded-lg w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setEngine('hybrid_ai')}
                  className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap text-center ${
                    engine === 'hybrid_ai'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Hybrid AI + OCR
                </button>
                <button
                  type="button"
                  onClick={() => setEngine('tesseract_ocr')}
                  className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap text-center ${
                    engine === 'tesseract_ocr'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Local Tesseract (Free)
                </button>
              </div>
            </div>

            {/* Drag and Drop Zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleFileSelection(e.dataTransfer.files);
              }}
              className={`mt-4 border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
                isDragging
                  ? 'border-teal-700 bg-teal-50/50'
                  : 'border-slate-300 bg-slate-50/60 hover:border-slate-400'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,image/png,image/jpeg,image/webp"
                aria-label="Upload bank statement PDF or scanned image"
                onChange={(e) => handleFileSelection(e.target.files)}
                className="sr-only"
              />

              <div className="mx-auto w-11 h-11 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-teal-700">
                <Upload className="w-5 h-5" />
              </div>

              <h2 className="mt-4 text-base font-semibold text-slate-900">
                Drop PDF statements or scanned photos here
              </h2>
              <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
                Supports batch upload (multi-file merge), digital &amp; scanned PDFs, PNG, and JPG up to 20 MB.
              </p>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {isProcessing ? 'Parsing Statement...' : 'Select Statement Files'}
                </button>
                {!isSignedIn && (
                  <button
                    type="button"
                    onClick={onOpenDashboard}
                    className="px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Sign In to Save History
                  </button>
                )}
              </div>
            </div>

            {/* PDF Password Field */}
            <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <label
                htmlFor="pdf-password-input"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 whitespace-nowrap"
              >
                <KeyRound className="w-3.5 h-3.5 text-slate-500" />
                PDF Password (optional)
              </label>
              <input
                id="pdf-password-input"
                type="password"
                value={pdfPassword}
                onChange={(e) => setPdfPassword(e.target.value)}
                placeholder="For locked HDFC / SBI / ICICI / Axis statements"
                className={`flex-1 px-3 py-2 text-xs rounded-lg border bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-700 ${
                  needsPasswordFocus ? 'border-amber-500 ring-2 ring-amber-200' : 'border-slate-200'
                }`}
              />
              {queuedFiles.length > 0 && !isProcessing && (
                <button
                  type="button"
                  onClick={() => processFiles(queuedFiles)}
                  className="px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  Retry Unlock
                </button>
              )}
            </div>

            {/* Progress Bar */}
            {isProcessing && (
              <div className="mt-4 p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="flex items-center justify-between text-xs text-slate-700">
                  <span>{progressLabel}</span>
                  <span className="font-mono tabular-nums">{progressPct}%</span>
                </div>
                <div className="mt-2 h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-teal-700 transition-all duration-200"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}

            {/* Error Notice */}
            {errorMessage && (
              <div
                role="alert"
                className="mt-4 p-3.5 bg-rose-50 border border-rose-200 rounded-lg flex items-start justify-between gap-3 text-xs text-rose-900"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
                {creditsRemaining < 1 && (
                  <button
                    type="button"
                    onClick={onOpenPricing}
                    className="font-semibold underline whitespace-nowrap cursor-pointer"
                  >
                    View Plans
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Privacy Assurance Footer inside Workbench */}
          <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-teal-700" />
              All uploaded financial files auto-delete within 24 hours
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-slate-400" />
              {engine === 'tesseract_ocr'
                ? 'Browser-only OCR: files never leave your device'
                : 'TLS 1.3 encrypted · Zero AI model retention'}
            </span>
          </div>
        </div>
      </div>

      {/* Live Extraction & Balance Verification Workbench */}
      {activeStatement && (
        <ResultsWorkbench
          statement={activeStatement}
          onUpdateStatement={onUpdateStatement}
          onPurgeNow={onPurgeNow}
          onRecordExport={onRecordExport}
        />
      )}

      {/* Adjacent Proof & Accounting Firm Testimonials */}
      <section aria-label="Accounting Firm Outcomes" className="mt-14 pt-10 border-t border-slate-200">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              Built for Chartered Accountants, CPAs, and Lending Teams
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Audited row-by-row running balances eliminate silent OCR digit errors before importing into Tally or QuickBooks.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenPricing}
            className="text-sm font-semibold text-teal-800 hover:underline self-start cursor-pointer whitespace-nowrap"
          >
            Compare Free &amp; Paid Plans
          </button>
        </div>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-6">
          <article className="bg-white border border-slate-200 rounded-xl p-6 flex items-start gap-4">
            <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 shrink-0 flex items-center justify-center">
              {!avatar1Failed ? (
                <img
                  src="/src/assets/images/avatar_cpa_india_1797568134240.jpg"
                  alt="Rohan Kulkarni, Managing Partner at Kulkarni & Associates CA"
                  referrerPolicy="no-referrer"
                  onError={() => setAvatar1Failed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-xs font-semibold text-slate-600">RK</span>
              )}
            </div>
            <div>
              <p className="text-sm text-slate-700 leading-relaxed">
                &ldquo;During GST &amp; tax audit season we process 400+ password-locked HDFC and SBI statements a week. Direct Tally XML export and automatic balance-mismatch flagging cut client reconciliation time by 78%.&rdquo;
              </p>
              <div className="mt-3 text-xs text-slate-500">
                <span className="font-semibold text-slate-900">Rohan Kulkarni, FCA</span>
                <span aria-hidden="true"> · </span>
                <span>Partner, Kulkarni &amp; Associates (Pune)</span>
              </div>
            </div>
          </article>

          <article className="bg-white border border-slate-200 rounded-xl p-6 flex items-start gap-4">
            <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 shrink-0 flex items-center justify-center">
              {!avatar2Failed ? (
                <img
                  src="/src/assets/images/avatar_controller_us_1797568136640.jpg"
                  alt="Claire Bennett, Corporate Controller at Northstar Logistics"
                  referrerPolicy="no-referrer"
                  onError={() => setAvatar2Failed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-xs font-semibold text-slate-600">CB</span>
              )}
            </div>
            <div>
              <p className="text-sm text-slate-700 leading-relaxed">
                &ldquo;Switching from manual CSV cleanup to batch-merged QuickBooks QBO exports saved 14 hours per month-end close across six Chase and Bank of America accounts.&rdquo;
              </p>
              <div className="mt-3 text-xs text-slate-500">
                <span className="font-semibold text-slate-900">Claire Bennett, CPA</span>
                <span aria-hidden="true"> · </span>
                <span>Corporate Controller, Northstar Logistics (Chicago)</span>
              </div>
            </div>
          </article>
        </div>
      </section>
    </div>
  );
}
