import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import multer from 'multer';
import { PDFDocument } from 'pdf-lib';
import { GoogleGenAI } from '@google/genai';
import { BANK_STATEMENT_SYSTEM_PROMPT, STATEMENT_EXTRACTION_SCHEMA } from './src/utils/extractionSpec.ts';
import { auditStatementBalance, categorizeTransaction, cleanDescription } from './src/utils/ledgerParser.ts';
import type { ParsedStatement, TransactionCategory, TransactionRow } from './src/types/ledger.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const VALID_CATEGORIES = new Set<TransactionCategory>([
  'Payroll',
  'Utilities',
  'UPI/Transfer',
  'Software & SaaS',
  'Tax & Compliance',
  'Banking & Fees',
  'Travel & Logistics',
  'Deposit & Revenue',
  'General Expense',
]);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/v1/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'LedgerParse Extraction API',
      retentionHours: 24,
      zeroRetentionAi: true,
      geminiConfigured: Boolean(getGeminiClient()),
    });
  });

  app.get('/api/v1/spec', (_req, res) => {
    res.json({
      model: 'gemini-4-hydrogen',
      store: false,
      systemPrompt: BANK_STATEMENT_SYSTEM_PROMPT,
      responseSchema: STATEMENT_EXTRACTION_SCHEMA,
    });
  });

  app.post('/api/v1/convert', upload.single('file'), async (req, res) => {
    const startMs = Date.now();
    try {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'Server Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets, or switch to Fast Local Tesseract OCR mode for offline client-side parsing.',
        });
        return;
      }

      const body = req.body ?? {};
      const file = req.file;
      const fileName = String(file?.originalname || body.fileName || 'statement.pdf').slice(0, 200);
      let pageCount = Number(body.pageCount) || 1;

      const inputBlocks: Array<
        | { type: 'document'; mime_type: string; data: string }
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'text'; text: string }
      > = [];

      if (Array.isArray(body.pageImagesBase64) && body.pageImagesBase64.length > 0) {
        const pages = body.pageImagesBase64.slice(0, 8) as string[];
        pageCount = Math.max(pageCount, pages.length);
        for (const dataUrl of pages) {
          const match = /^data:(image\/[a-zA-Z+]+);base64,(.+)$/.exec(dataUrl);
          if (match) {
            inputBlocks.push({
              type: 'image',
              mime_type: match[1],
              data: match[2],
            });
          }
        }
      } else if (file) {
        const mime = file.mimetype || 'application/pdf';
        if (mime === 'application/pdf' || fileName.toLowerCase().endsWith('.pdf')) {
          try {
            const pdfDoc = await PDFDocument.load(file.buffer, { ignoreEncryption: true });
            pageCount = pdfDoc.getPageCount();
          } catch {
            // Keep provided pageCount fallback
          }
          inputBlocks.push({
            type: 'document',
            mime_type: 'application/pdf',
            data: file.buffer.toString('base64'),
          });
        } else if (mime.startsWith('image/')) {
          inputBlocks.push({
            type: 'image',
            mime_type: mime,
            data: file.buffer.toString('base64'),
          });
        } else {
          res.status(400).json({ error: 'Unsupported file format. Upload PDF, PNG, JPG, or WEBP.' });
          return;
        }
      } else if (typeof body.dataBase64 === 'string' && body.dataBase64.length > 0) {
        const mimeType = String(body.mimeType || 'application/pdf');
        const cleanedB64 = body.dataBase64.replace(/^data:[^;]+;base64,/, '');
        if (mimeType === 'application/pdf') {
          try {
            const buf = Buffer.from(cleanedB64, 'base64');
            const pdfDoc = await PDFDocument.load(buf, { ignoreEncryption: true });
            pageCount = pdfDoc.getPageCount();
          } catch {
            // ignore
          }
          inputBlocks.push({ type: 'document', mime_type: 'application/pdf', data: cleanedB64 });
        } else {
          inputBlocks.push({ type: 'image', mime_type: mimeType, data: cleanedB64 });
        }
      } else if (typeof body.ocrText === 'string' && body.ocrText.trim().length > 0) {
        inputBlocks.push({
          type: 'text',
          text: `Extracted OCR statement text:\n\n${body.ocrText.slice(0, 100000)}`,
        });
      } else {
        res.status(400).json({ error: 'No statement file, page images, or OCR text provided.' });
        return;
      }

      inputBlocks.push({
        type: 'text',
        text: `Extract every transaction from "${fileName}" (${pageCount} page(s)) into the strict JSON schema. Merge wrapped descriptions, ignore repeated page headers/footers, and verify running balance math.`,
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction: BANK_STATEMENT_SYSTEM_PROMPT,
        input: inputBlocks,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: STATEMENT_EXTRACTION_SCHEMA,
        },
      });

      const rawOutput = interaction.output_text?.trim();
      if (!rawOutput) {
        res.status(502).json({ error: 'Extraction engine returned an empty response.' });
        return;
      }

      const parsedJson = JSON.parse(rawOutput) as {
        bankName?: string;
        accountMasked?: string;
        currency?: ParsedStatement['currency'];
        statementPeriod?: string;
        openingBalance?: number;
        closingBalance?: number;
        transactions?: Array<{
          date?: string;
          description?: string;
          reference?: string;
          category?: string;
          debit?: number;
          credit?: number;
          balance?: number;
        }>;
      };

      const openingBalance = Number(parsedJson.openingBalance) || 0;
      const normalizedRows: TransactionRow[] = (parsedJson.transactions ?? []).map((tx, idx) => {
        const debit = Math.max(0, Number(tx.debit) || 0);
        const credit = Math.max(0, Number(tx.credit) || 0);
        const description = cleanDescription(String(tx.description || 'Bank Transaction'));
        const cat = VALID_CATEGORIES.has(tx.category as TransactionCategory)
          ? (tx.category as TransactionCategory)
          : categorizeTransaction(description, credit, debit);
        return {
          id: `ai-tx-${idx + 1}`,
          date: String(tx.date || ''),
          description,
          reference: tx.reference ? String(tx.reference).trim() : undefined,
          category: cat,
          debit,
          credit,
          balance: Number(tx.balance) || 0,
        };
      });

      const { auditedRows, summary } = auditStatementBalance(openingBalance, normalizedRows);
      const closingBalance =
        Number(parsedJson.closingBalance) ||
        (auditedRows.length > 0 ? auditedRows[auditedRows.length - 1].balance : openingBalance);

      const now = new Date();
      const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      const allowedCurrencies = new Set(['INR', 'USD', 'GBP', 'EUR', 'SGD']);
      const currency = allowedCurrencies.has(String(parsedJson.currency))
        ? (parsedJson.currency as ParsedStatement['currency'])
        : 'USD';

      const statement: ParsedStatement = {
        id: `stmt-${Date.now()}`,
        fileName,
        bankName: String(parsedJson.bankName || 'Detected Bank'),
        accountMasked: String(parsedJson.accountMasked || '•••• 0000'),
        currency,
        statementPeriod: String(parsedJson.statementPeriod || 'Extracted Period'),
        openingBalance,
        closingBalance,
        pageCount,
        engineUsed: 'hybrid_ai',
        processingMs: Date.now() - startMs,
        createdAtIso: now.toISOString(),
        expiresAtIso: expires.toISOString(),
        transactions: auditedRows,
      };

      res.json({
        statement,
        audit: summary,
        retentionPolicy: {
          rawFileStored: false,
          autoDeleteAtIso: expires.toISOString(),
        },
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Statement conversion failed.';
      console.error('Convert API error:', msg);
      res.status(500).json({ error: msg });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    } else {
      console.warn(`Warning: dist directory not found at ${distDir}`);
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LedgerParse server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start LedgerParse server:', err);
  process.exit(1);
});
