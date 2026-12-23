import { type User } from 'firebase/auth';
import { useCallback, useEffect, useState } from 'react';
import { ApiDocsView } from './components/ApiDocsView';
import { ConverterView } from './components/ConverterView';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar, type NavTab } from './components/Navbar';
import { PricingView } from './components/PricingView';
import { SecurityView } from './components/SecurityView';
import { SupportedBanksView } from './components/SupportedBanksView';
import {
  consumeUserCredits,
  createApiKeyRecord,
  deleteConversionJobNow,
  ensureUserAccount,
  loadActiveConversionJobs,
  loadApiKeys,
  purgeAllConversionJobsNow,
  recordConversionJob,
  revokeApiKey,
  signInWithGoogle,
  signOutAccount,
  subscribeToAuth,
  testFirestoreConnection,
  upgradeUserPlan,
} from './lib/firebase';
import type {
  ApiKeyDoc,
  ConversionJobDoc,
  ExportFormat,
  ParsedStatement,
  PlanTier,
  UserAccountDoc,
} from './types/ledger';
import { auditStatementBalance, SAMPLE_STATEMENTS } from './utils/ledgerParser';

const ANON_CREDITS_KEY = 'ledgerparse_anon_credits_v2';

function readAnonCredits(): number {
  try {
    const raw = localStorage.getItem(ANON_CREDITS_KEY);
    if (raw === null) return 15;
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) && n >= 0 ? n : 15;
  } catch {
    return 15;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('converter');
  const [activeStatement, setActiveStatement] = useState<ParsedStatement | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);

  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [account, setAccount] = useState<UserAccountDoc | null>(null);
  const [jobs, setJobs] = useState<ConversionJobDoc[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyDoc[]>([]);
  const [anonCredits, setAnonCredits] = useState<number>(() => readAnonCredits());

  useEffect(() => {
    void testFirestoreConnection();
    const unsub = subscribeToAuth((user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const refreshSignedInData = useCallback(async (user: User) => {
    const acc = await ensureUserAccount(user);
    setAccount(acc);
    const [activeJobs, keys] = await Promise.all([
      loadActiveConversionJobs(user.uid),
      loadApiKeys(user.uid),
    ]);
    setJobs(activeJobs);
    setApiKeys(keys);
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!firebaseUser) {
      setAccount(null);
      setJobs([]);
      setApiKeys([]);
      return;
    }
    void refreshSignedInData(firebaseUser);
  }, [authReady, firebaseUser, refreshSignedInData]);

  const effectiveCredits = firebaseUser && account ? account.creditsRemaining : anonCredits;

  const handleStatementReady = async (statement: ParsedStatement, isSample = false) => {
    setActiveStatement(statement);
    setActiveJobId(null);

    if (!isSample && statement.engineUsed === 'hybrid_ai') {
      if (firebaseUser && account) {
        await consumeUserCredits(firebaseUser.uid, statement.pageCount);
        const { summary } = auditStatementBalance(statement.openingBalance, statement.transactions);
        const jobId = await recordConversionJob(firebaseUser.uid, {
          fileName: statement.fileName,
          bankName: statement.bankName,
          engineUsed: statement.engineUsed,
          pageCount: statement.pageCount,
          transactionCount: statement.transactions.length,
          mathDiscrepancies: summary.discrepancyCount,
          exportFormat: 'preview',
        });
        setActiveJobId(jobId);
        await refreshSignedInData(firebaseUser);
      } else {
        const nextAnon = Math.max(0, anonCredits - statement.pageCount);
        setAnonCredits(nextAnon);
        try {
          localStorage.setItem(ANON_CREDITS_KEY, String(nextAnon));
        } catch {
          // ignore storage errors
        }
      }
    } else if (!isSample && firebaseUser && account) {
      const { summary } = auditStatementBalance(statement.openingBalance, statement.transactions);
      const jobId = await recordConversionJob(firebaseUser.uid, {
        fileName: statement.fileName,
        bankName: statement.bankName,
        engineUsed: statement.engineUsed,
        pageCount: statement.pageCount,
        transactionCount: statement.transactions.length,
        mathDiscrepancies: summary.discrepancyCount,
        exportFormat: 'preview',
      });
      setActiveJobId(jobId);
      await refreshSignedInData(firebaseUser);
    }
  };

  const handlePurgeNow = async () => {
    if (firebaseUser && activeJobId) {
      await deleteConversionJobNow(firebaseUser.uid, activeJobId);
      await refreshSignedInData(firebaseUser);
    }
    setActiveStatement(null);
    setActiveJobId(null);
  };

  const handleRecordExport = async (format: ExportFormat) => {
    if (firebaseUser && activeJobId) {
      const { updateConversionExportFormat } = await import('./lib/firebase');
      await updateConversionExportFormat(firebaseUser.uid, activeJobId, format);
      await refreshSignedInData(firebaseUser);
    }
  };

  const handleLoadBankSample = (sampleId: 'hdfc_india' | 'chase_us' | 'sbi_india') => {
    const sample = SAMPLE_STATEMENTS[sampleId]();
    setActiveStatement(sample);
    setActiveJobId(null);
    setActiveTab('converter');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectPlan = async (plan: PlanTier, creditsToAdd: number) => {
    if (!firebaseUser) return;
    await upgradeUserPlan(firebaseUser.uid, plan, creditsToAdd);
    await refreshSignedInData(firebaseUser);
  };

  const handleDeleteJob = async (jobId: string) => {
    if (!firebaseUser) return;
    await deleteConversionJobNow(firebaseUser.uid, jobId);
    if (activeJobId === jobId) {
      setActiveJobId(null);
      setActiveStatement(null);
    }
    await refreshSignedInData(firebaseUser);
  };

  const handlePurgeAllJobs = async () => {
    if (!firebaseUser) return;
    await purgeAllConversionJobsNow(
      firebaseUser.uid,
      jobs.map((j) => j.id),
    );
    setActiveJobId(null);
    setActiveStatement(null);
    await refreshSignedInData(firebaseUser);
  };

  const handleCreateApiKey = async (label: string) => {
    if (!firebaseUser) return '';
    const { plainKey } = await createApiKeyRecord(firebaseUser.uid, label);
    await refreshSignedInData(firebaseUser);
    return plainKey;
  };

  const handleRevokeApiKey = async (keyId: string) => {
    if (!firebaseUser) return;
    await revokeApiKey(firebaseUser.uid, keyId);
    await refreshSignedInData(firebaseUser);
  };

  const handleSelectTab = (tab: NavTab) => {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
        <Navbar
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          isSignedIn={Boolean(firebaseUser)}
          userDisplayName={account?.displayName || firebaseUser?.displayName || undefined}
        />

        <main className="flex-1">
          {activeTab === 'converter' && (
            <ConverterView
              activeStatement={activeStatement}
              onStatementReady={handleStatementReady}
              onUpdateStatement={setActiveStatement}
              onPurgeNow={handlePurgeNow}
              onRecordExport={handleRecordExport}
              creditsRemaining={effectiveCredits}
              isSignedIn={Boolean(firebaseUser)}
              onOpenPricing={() => handleSelectTab('pricing')}
              onOpenDashboard={() => handleSelectTab('dashboard')}
            />
          )}

          {activeTab === 'banks' && <SupportedBanksView onLoadBankSample={handleLoadBankSample} />}

          {activeTab === 'pricing' && (
            <PricingView
              currentPlan={account?.planTier ?? 'free'}
              isSignedIn={Boolean(firebaseUser)}
              onSelectPlan={handleSelectPlan}
              onSignInPrompt={() => handleSelectTab('dashboard')}
            />
          )}

          {activeTab === 'api' && <ApiDocsView onOpenDashboard={() => handleSelectTab('dashboard')} />}

          {activeTab === 'security' && <SecurityView />}

          {activeTab === 'dashboard' && (
            <DashboardView
              isSignedIn={Boolean(firebaseUser)}
              authReady={authReady}
              account={account}
              anonCreditsLeft={anonCredits}
              jobs={jobs}
              apiKeys={apiKeys}
              onSignIn={async () => {
                await signInWithGoogle();
              }}
              onSignOut={async () => {
                await signOutAccount();
              }}
              onDeleteJob={handleDeleteJob}
              onPurgeAllJobs={handlePurgeAllJobs}
              onCreateApiKey={handleCreateApiKey}
              onRevokeApiKey={handleRevokeApiKey}
              onOpenPricing={() => handleSelectTab('pricing')}
            />
          )}
        </main>

        <footer className="border-t border-slate-200 bg-white mt-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
            <div>
              <span className="font-semibold text-slate-900">LedgerParse</span>{' '}
              <span className="mx-1" aria-hidden="true">·</span>{' '}
              <span>Bank Statement Converter with 24-Hour Auto-Deletion</span>
            </div>
            <div className="flex flex-wrap items-center gap-5">
              <button type="button" onClick={() => handleSelectTab('converter')} className="hover:text-slate-900 cursor-pointer">
                Converter
              </button>
              <button type="button" onClick={() => handleSelectTab('banks')} className="hover:text-slate-900 cursor-pointer">
                Supported Banks
              </button>
              <button type="button" onClick={() => handleSelectTab('pricing')} className="hover:text-slate-900 cursor-pointer">
                Pricing
              </button>
              <button type="button" onClick={() => handleSelectTab('api')} className="hover:text-slate-900 cursor-pointer">
                API
              </button>
              <button type="button" onClick={() => handleSelectTab('security')} className="hover:text-slate-900 cursor-pointer">
                Security
              </button>
            </div>
          </div>
        </footer>
      </div>
    </ErrorBoundary>
  );
}
