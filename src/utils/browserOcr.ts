import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import Tesseract from 'tesseract.js';
import type { ParsedStatement } from '../types/ledger';
import { parseOcrStatementText } from './ledgerParser';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfInspectionResult {
  pageCount: number;
  extractedText: string;
  renderedPageDataUrls: string[];
  wasPasswordProtected: boolean;
}

export class PdfPasswordRequiredError extends Error {
  constructor(message = 'This PDF is password-protected. Please enter the PDF password to unlock it.') {
    super(message);
    this.name = 'PdfPasswordRequiredError';
  }
}

export async function inspectAndRenderPdf(
  file: File,
  password?: string,
  maxRenderPages = 6,
  onProgress?: (label: string, progress: number) => void,
): Promise<PdfInspectionResult> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    password: password || undefined,
  });

  let pdf: pdfjsLib.PDFDocumentProxy;
  try {
    pdf = await loadingTask.promise;
  } catch (err: unknown) {
    const errObj = err as { name?: string; code?: number; message?: string };
    if (
      errObj?.name === 'PasswordException' ||
      errObj?.code === 1 ||
      errObj?.code === 2 ||
      /password/i.test(errObj?.message || '')
    ) {
      throw new PdfPasswordRequiredError(
        password
          ? 'Incorrect PDF password. Check your bank password format (e.g. DOB or Customer ID).'
          : 'This PDF is password-protected. Enter the statement password below to unlock.',
      );
    }
    throw err;
  }

  const pageCount = pdf.numPages;
  const pagesToProcess = Math.min(pageCount, maxRenderPages);
  const textParts: string[] = [];
  const renderedPageDataUrls: string[] = [];

  for (let i = 1; i <= pagesToProcess; i++) {
    onProgress?.(`Reading PDF page ${i} of ${pageCount}`, Math.round((i / pagesToProcess) * 45));
    const page = await pdf.getPage(i);
    const textContent = await page.getTextContent();
    const pageText = textContent.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .trim();
    if (pageText) {
      textParts.push(pageText);
    }

    const viewport = page.getViewport({ scale: 1.8 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      renderedPageDataUrls.push(canvas.toDataURL('image/jpeg', 0.88));
    }
  }

  return {
    pageCount,
    extractedText: textParts.join('\n'),
    renderedPageDataUrls,
    wasPasswordProtected: Boolean(password),
  };
}

export async function runBrowserTesseractOcr(
  file: File,
  password?: string,
  onProgress?: (label: string, progress: number) => void,
): Promise<ParsedStatement> {
  const start = Date.now();
  let pageCount = 1;
  let ocrInputs: Array<string | File> = [];
  let embeddedPdfText = '';

  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    const inspected = await inspectAndRenderPdf(file, password, 5, onProgress);
    pageCount = inspected.pageCount;
    embeddedPdfText = inspected.extractedText;
    ocrInputs = inspected.renderedPageDataUrls;
  } else {
    ocrInputs = [file];
  }

  // If the PDF already contains rich selectable digital text (>120 chars), parse directly + fast OCR fallback
  let combinedText = '';
  if (embeddedPdfText.trim().length > 140) {
    onProgress?.('Parsing unlocked PDF text layer...', 80);
    combinedText = embeddedPdfText;
  } else {
    const pageTexts: string[] = [];
    for (let i = 0; i < ocrInputs.length; i++) {
      onProgress?.(`Running Tesseract OCR on page ${i + 1} of ${ocrInputs.length}`, 45 + Math.round(((i + 1) / ocrInputs.length) * 50));
      const result = await Tesseract.recognize(ocrInputs[i], 'eng', {
        logger: (m) => {
          if (m.status === 'recognizing text' && typeof m.progress === 'number') {
            const pct = 45 + Math.round(((i + m.progress) / ocrInputs.length) * 50);
            onProgress?.(`Tesseract OCR page ${i + 1}/${ocrInputs.length}`, pct);
          }
        },
      });
      pageTexts.push(result.data.text);
    }
    combinedText = pageTexts.join('\n');
  }

  onProgress?.('Auditing running balance math...', 98);
  const parsed = parseOcrStatementText(combinedText, { fileName: file.name });
  return {
    ...parsed,
    pageCount,
    processingMs: Math.max(25, Date.now() - start),
  };
}
