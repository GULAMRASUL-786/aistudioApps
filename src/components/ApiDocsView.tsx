import { Check, Copy, Play } from 'lucide-react';
import { useState } from 'react';
import { BANK_STATEMENT_SYSTEM_PROMPT, STATEMENT_EXTRACTION_SCHEMA } from '../utils/extractionSpec';

interface ApiDocsViewProps {
  onOpenDashboard: () => void;
}

export function ApiDocsView({ onOpenDashboard }: ApiDocsViewProps) {
  const [copiedBlock, setCopiedBlock] = useState<'prompt' | 'schema' | 'curl' | null>(null);
  const [sandboxOutput, setSandboxOutput] = useState<string | null>(null);
  const [sandboxLoading, setSandboxLoading] = useState(false);

  const schemaPretty = JSON.stringify(STATEMENT_EXTRACTION_SCHEMA, null, 2);

  const curlSnippet = `curl -X POST https://your-domain.com/api/v1/convert \\
  -H "Authorization: Bearer lp_live_your_key" \\
  -F "file=@HDFC_Statement.pdf"`;

  const copyText = async (block: 'prompt' | 'schema' | 'curl', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBlock(block);
      setTimeout(() => setCopiedBlock(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const runLiveHealthAndSpecCheck = async () => {
    setSandboxLoading(true);
    try {
      const [healthRes, specRes] = await Promise.all([fetch('/api/v1/health'), fetch('/api/v1/spec')]);
      const health = await healthRes.json();
      const spec = await specRes.json();
      setSandboxOutput(
        JSON.stringify(
          {
            health,
            specSummary: {
              model: spec.model,
              store: spec.store,
              requiredTopLevelFields: spec.responseSchema?.required ?? [],
            },
          },
          null,
          2,
        ),
      );
    } catch (err: unknown) {
      setSandboxOutput(
        JSON.stringify({ error: err instanceof Error ? err.message : 'Request failed' }, null, 2),
      );
    } finally {
      setSandboxLoading(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Developer REST API &amp; Extraction Schema
          </h1>
          <p className="mt-2 text-sm text-slate-600 max-w-2xl">
            Integrate zero-retention bank statement parsing into fintech underwriting, ERP sync, or accounting pipelines using structured JSON outputs and running-balance validation.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenDashboard}
          className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap self-start"
        >
          Manage API Keys
        </button>
      </div>

      {/* Live Endpoint Tester */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">Live Backend API Probe</h2>
            <p className="mt-1 text-xs text-slate-600">
              Query <span className="font-mono">GET /api/v1/health</span> and{' '}
              <span className="font-mono">GET /api/v1/spec</span> directly against this running server.
            </p>
          </div>
          <button
            type="button"
            disabled={sandboxLoading}
            onClick={runLiveHealthAndSpecCheck}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            {sandboxLoading ? 'Calling API...' : 'Run Live Endpoint Test'}
          </button>
        </div>

        {sandboxOutput && (
          <pre className="mt-4 p-4 bg-slate-900 text-slate-100 rounded-lg text-xs font-mono overflow-x-auto">
            {sandboxOutput}
          </pre>
        )}
      </section>

      {/* cURL Endpoint Reference */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900">01. Multipart Conversion Endpoint</h2>
          <button
            type="button"
            onClick={() => copyText('curl', curlSnippet)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 cursor-pointer"
          >
            {copiedBlock === 'curl' ? <Check className="w-3.5 h-3.5 text-teal-700" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedBlock === 'curl' ? 'Copied' : 'Copy'}
          </button>
        </div>
        <pre className="mt-3 p-4 bg-slate-900 text-slate-100 rounded-lg text-xs font-mono overflow-x-auto">
          {curlSnippet}
        </pre>
      </section>

      {/* Exact System Prompt & Strict JSON Schema */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900">02. Exact Extraction System Prompt</h2>
            <button
              type="button"
              onClick={() => copyText('prompt', BANK_STATEMENT_SYSTEM_PROMPT)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 cursor-pointer"
            >
              {copiedBlock === 'prompt' ? (
                <Check className="w-3.5 h-3.5 text-teal-700" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedBlock === 'prompt' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Used by Gemini 4 Hydrogen (<span className="font-mono">store: false</span>) and compatible with OpenAI Structured Outputs.
          </p>
          <pre className="mt-3 flex-1 p-4 bg-slate-900 text-slate-100 rounded-lg text-xs font-mono whitespace-pre-wrap overflow-y-auto max-h-96">
            {BANK_STATEMENT_SYSTEM_PROMPT}
          </pre>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900">03. Strict JSON Output Schema</h2>
            <button
              type="button"
              onClick={() => copyText('schema', schemaPretty)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 cursor-pointer"
            >
              {copiedBlock === 'schema' ? (
                <Check className="w-3.5 h-3.5 text-teal-700" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedBlock === 'schema' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Passed verbatim to <span className="font-mono">response_format.schema</span> to guarantee deterministic ledger columns.
          </p>
          <pre className="mt-3 flex-1 p-4 bg-slate-900 text-slate-100 rounded-lg text-xs font-mono overflow-auto max-h-96">
            {schemaPretty}
          </pre>
        </section>
      </div>
    </div>
  );
}
