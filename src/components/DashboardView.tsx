import { Key, LogOut, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { ApiKeyDoc, ConversionJobDoc, UserAccountDoc } from '../types/ledger';

interface DashboardViewProps {
  isSignedIn: boolean;
  authReady: boolean;
  account: UserAccountDoc | null;
  anonCreditsLeft: number;
  jobs: ConversionJobDoc[];
  apiKeys: ApiKeyDoc[];
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onDeleteJob: (jobId: string) => Promise<void>;
  onPurgeAllJobs: () => Promise<void>;
  onCreateApiKey: (label: string) => Promise<string>;
  onRevokeApiKey: (keyId: string) => Promise<void>;
  onOpenPricing: () => void;
}

export function DashboardView({
  isSignedIn,
  authReady,
  account,
  anonCreditsLeft,
  jobs,
  apiKeys,
  onSignIn,
  onSignOut,
  onDeleteJob,
  onPurgeAllJobs,
  onCreateApiKey,
  onRevokeApiKey,
  onOpenPricing,
}: DashboardViewProps) {
  const [keyLabel, setKeyLabel] = useState('');
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [creatingKey, setCreatingKey] = useState(false);

  const handleSignInClick = async () => {
    setAuthError(null);
    try {
      await onSignIn();
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in cancelled or failed.');
    }
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyLabel.trim()) return;
    setCreatingKey(true);
    try {
      const secret = await onCreateApiKey(keyLabel.trim());
      setNewlyCreatedKey(secret);
      setKeyLabel('');
    } finally {
      setCreatingKey(false);
    }
  };

  const formatExpiryCountdown = (expiresAtMs: number) => {
    const diff = Math.max(0, expiresAtMs - Date.now());
    const hrs = Math.floor(diff / (1000 * 60 * 60));
    const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  };

  if (!authReady) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-white border border-slate-200 rounded-xl p-8 animate-pulse space-y-4">
          <div className="h-6 bg-slate-200 rounded w-48" />
          <div className="h-4 bg-slate-100 rounded w-80" />
        </div>
      </div>
    );
  }

  if (!isSignedIn || !account) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-white border border-slate-200 rounded-xl p-8">
          <h1 className="text-2xl font-bold text-slate-900">Sign In to Your LedgerParse Dashboard</h1>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            You currently have <span className="font-mono font-semibold text-slate-900">{anonCreditsLeft}</span> anonymous trial pages left. Sign in with Google to sync your 15 free AI credits across devices, view your 24-hour auto-expiring conversion audit log, and generate REST API keys.
          </p>

          {authError && (
            <p className="mt-4 p-3 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg">
              {authError}
            </p>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSignInClick}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors cursor-pointer"
            >
              Continue with Google
            </button>
            <button
              type="button"
              onClick={onOpenPricing}
              className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              View Plans &amp; Pricing
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      {/* Account Summary Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-xs text-slate-500">
            <span>{account.email}</span>
            <span aria-hidden="true"> · </span>
            <span className="uppercase font-mono">{account.planTier} Plan</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">{account.displayName}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onOpenPricing}
            className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            Upgrade / Add Credits
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Remaining AI Page Credits</div>
          <div className="mt-1.5 text-2xl font-bold font-mono text-teal-800 tabular-nums">
            {account.creditsRemaining.toLocaleString()}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Total Pages Converted</div>
          <div className="mt-1.5 text-2xl font-bold font-mono text-slate-900 tabular-nums">
            {account.totalPagesConverted.toLocaleString()}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">Auto-Deletion Window</div>
          <div className="mt-1.5 text-2xl font-bold font-mono text-slate-900 tabular-nums">24 Hours</div>
        </div>
      </div>

      {/* Ephemeral 24h Conversion Audit History */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">24-Hour Ephemeral Conversion Log</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Metadata-only log (raw PDFs and transaction amounts are never stored). Entries auto-purge at 24h.
            </p>
          </div>
          {jobs.length > 0 && (
            <button
              type="button"
              onClick={onPurgeAllJobs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg hover:bg-rose-100 transition-colors cursor-pointer whitespace-nowrap self-start"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Purge All History Now
            </button>
          )}
        </div>

        {jobs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            <ShieldCheck className="w-6 h-6 text-teal-700 mx-auto mb-2" />
            No active conversion logs. Uploaded statements automatically purge within 24 hours.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Document</th>
                  <th className="py-2.5 px-4">Bank</th>
                  <th className="py-2.5 px-4 text-right">Pages</th>
                  <th className="py-2.5 px-4 text-right">Rows</th>
                  <th className="py-2.5 px-4">Export</th>
                  <th className="py-2.5 px-4">Auto-Delete In</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobs.map((job) => (
                  <tr key={job.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-medium text-slate-900 text-xs">{job.fileName}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">{job.bankName}</td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums">{job.pageCount}</td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums">{job.transactionCount}</td>
                    <td className="py-2.5 px-4 font-mono text-xs uppercase text-slate-700">{job.exportFormat}</td>
                    <td className="py-2.5 px-4 font-mono text-xs text-amber-700 tabular-nums">
                      {formatExpiryCountdown(job.expiresAtMs)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onDeleteJob(job.id)}
                        className="text-xs font-medium text-rose-700 hover:underline cursor-pointer"
                      >
                        Purge Now
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* REST API Key Management */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">Developer API Keys</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Generate scoped bearer keys for automated <span className="font-mono">POST /api/v1/convert</span> integrations.
            </p>
          </div>

          <form onSubmit={handleCreateKey} className="flex items-center gap-2">
            <input
              type="text"
              value={keyLabel}
              onChange={(e) => setKeyLabel(e.target.value)}
              placeholder="Key label (e.g. Tally Sync)"
              aria-label="API key label"
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-700 w-52"
            />
            <button
              type="submit"
              disabled={creatingKey || !keyLabel.trim()}
              className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Key
            </button>
          </form>
        </div>

        {newlyCreatedKey && (
          <div className="mt-4 p-3.5 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-900">
            <div className="font-semibold">Copy your new API key now (shown once):</div>
            <div className="mt-1 font-mono select-all break-all">{newlyCreatedKey}</div>
          </div>
        )}

        <div className="mt-5 divide-y divide-slate-100 border-t border-slate-100">
          {apiKeys.length === 0 ? (
            <div className="py-6 text-xs text-slate-500 flex items-center gap-2">
              <Key className="w-4 h-4 text-slate-400" />
              No API keys created yet.
            </div>
          ) : (
            apiKeys.map((k) => (
              <div key={k.id} className="py-3 flex items-center justify-between gap-4 text-xs">
                <div>
                  <span className="font-semibold text-slate-900">{k.label}</span>
                  <span className="mx-2 text-slate-300">·</span>
                  <span className="font-mono text-slate-600">{k.keyPrefix}••••••••</span>
                  <span className="mx-2 text-slate-300">·</span>
                  <span className={k.status === 'active' ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                    {k.status === 'active' ? 'Active' : 'Revoked'}
                  </span>
                </div>
                {k.status === 'active' && (
                  <button
                    type="button"
                    onClick={() => onRevokeApiKey(k.id)}
                    className="text-rose-700 font-medium hover:underline cursor-pointer"
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
