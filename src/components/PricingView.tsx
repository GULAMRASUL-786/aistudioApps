import { Check } from 'lucide-react';
import { useState } from 'react';
import type { PlanTier } from '../types/ledger';

interface PricingViewProps {
  currentPlan: PlanTier;
  isSignedIn: boolean;
  onSelectPlan: (plan: PlanTier, creditsToAdd: number) => Promise<void>;
  onSignInPrompt: () => void;
}

interface PlanSpec {
  id: PlanTier;
  name: string;
  audience: string;
  usdMonthly: number;
  inrMonthly: number;
  pagesLabel: string;
  creditsGranted: number;
  isOneTime?: boolean;
  features: string[];
  highlighted?: boolean;
}

const PLANS: PlanSpec[] = [
  {
    id: 'free',
    name: 'Free Trial',
    audience: 'For testing extraction accuracy',
    usdMonthly: 0,
    inrMonthly: 0,
    pagesLabel: '15 free pages (no sign-in required)',
    creditsGranted: 15,
    features: [
      'Unlimited Fast Local Tesseract OCR',
      '15 free AI multimodal pages included',
      'Excel (.xlsx), CSV & JSON exports',
      '24-hour strict auto-deletion',
    ],
  },
  {
    id: 'starter',
    name: 'Starter',
    audience: 'For freelancers & small businesses',
    usdMonthly: 15,
    inrMonthly: 999,
    pagesLabel: '300 pages / month',
    creditsGranted: 300,
    features: [
      '300 Hybrid AI + OCR pages monthly',
      'Password-protected PDF unlocking',
      'Row-by-row balance math verification',
      'QuickBooks QBO, OFX & Tally XML',
    ],
  },
  {
    id: 'pro',
    name: 'CA / Pro',
    audience: 'For Chartered Accountants & bookkeepers',
    usdMonthly: 39,
    inrMonthly: 2499,
    pagesLabel: '1,500 pages / month',
    creditsGranted: 1500,
    highlighted: true,
    features: [
      '1,500 Hybrid AI + OCR pages monthly',
      'Multi-statement batch upload & merge',
      'Native TallyPrime XML + QBO + Excel',
      'Priority parsing & custom bank rules',
    ],
  },
  {
    id: 'business',
    name: 'Business Scale',
    audience: 'For CPA firms, lenders & fintech teams',
    usdMonthly: 119,
    inrMonthly: 7999,
    pagesLabel: '6,000 pages / month',
    creditsGranted: 6000,
    features: [
      '6,000 pages monthly + REST API access',
      'Dedicated webhooks & JSON schema sync',
      'Zero-retention Gemini & local OCR routing',
      'Dedicated custom bank template SLA',
    ],
  },
];

export function PricingView({
  currentPlan,
  isSignedIn,
  onSelectPlan,
  onSignInPrompt,
}: PricingViewProps) {
  const [billing, setBilling] = useState<'monthly' | 'annual'>('monthly');
  const [currency, setCurrency] = useState<'USD' | 'INR'>('USD');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busyPlan, setBusyPlan] = useState<PlanTier | null>(null);

  const formatPrice = (plan: PlanSpec) => {
    if (plan.usdMonthly === 0) return currency === 'INR' ? '₹0' : '$0';
    const base = currency === 'INR' ? plan.inrMonthly : plan.usdMonthly;
    const discounted = billing === 'annual' ? Math.round(base * 0.7) : base;
    return currency === 'INR'
      ? `₹${discounted.toLocaleString('en-IN')}`
      : `$${discounted.toLocaleString('en-US')}`;
  };

  const handleChoose = async (plan: PlanSpec) => {
    if (!isSignedIn) {
      onSignInPrompt();
      return;
    }
    setBusyPlan(plan.id);
    setStatusMsg(null);
    try {
      await onSelectPlan(plan.id, plan.creditsGranted);
      setStatusMsg(
        `Account updated to ${plan.name}. Added ${plan.creditsGranted.toLocaleString()} page credits.`,
      );
    } finally {
      setBusyPlan(null);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8 border-b border-slate-200">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Transparent Page-Credit Pricing
          </h1>
          <p className="mt-2 text-sm text-slate-600 max-w-2xl">
            Pay per page converted, not per file. Fast Local Tesseract OCR in your browser is always free and unlimited.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setBilling('monthly')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                billing === 'monthly' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBilling('annual')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                billing === 'annual' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Annual (Save 30%)
            </button>
          </div>

          <div className="inline-flex p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setCurrency('USD')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                currency === 'USD' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              USD ($)
            </button>
            <button
              type="button"
              onClick={() => setCurrency('INR')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                currency === 'INR' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              INR (₹)
            </button>
          </div>
        </div>
      </div>

      {statusMsg && (
        <div className="mt-6 p-4 bg-teal-50 border border-teal-200 rounded-xl text-sm font-medium text-teal-900">
          {statusMsg}
        </div>
      )}

      {/* Tier Cards */}
      <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        {PLANS.map((plan) => {
          const isCurrent = isSignedIn && currentPlan === plan.id;
          return (
            <article
              key={plan.id}
              className={`bg-white rounded-xl p-6 flex flex-col justify-between border ${
                plan.highlighted ? 'border-teal-700 ring-1 ring-teal-700' : 'border-slate-200'
              }`}
            >
              <div>
                <div className="text-xs text-slate-500">{plan.audience}</div>
                <h2 className="mt-1 text-lg font-bold text-slate-900">{plan.name}</h2>

                <div className="mt-4 flex items-baseline gap-1">
                  <span className="text-3xl font-bold font-mono text-slate-900 tabular-nums">
                    {formatPrice(plan)}
                  </span>
                  {plan.usdMonthly > 0 && <span className="text-xs text-slate-500">/ month</span>}
                </div>
                <div className="mt-1 text-xs font-mono font-medium text-teal-800">{plan.pagesLabel}</div>

                <ul className="mt-5 pt-5 border-t border-slate-100 space-y-2.5 text-xs text-slate-700">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <Check className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                disabled={busyPlan === plan.id}
                onClick={() => handleChoose(plan)}
                className={`mt-6 w-full py-2.5 px-4 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  isCurrent
                    ? 'bg-slate-100 text-slate-800 border border-slate-300'
                    : plan.highlighted
                      ? 'bg-teal-700 text-white hover:bg-teal-800'
                      : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                {busyPlan === plan.id
                  ? 'Activating...'
                  : isCurrent
                    ? 'Current Plan (Top Up Credits)'
                    : isSignedIn
                      ? `Activate ${plan.name}`
                      : 'Sign In to Activate'}
              </button>
            </article>
          );
        })}
      </div>

      {/* Pay-As-You-Go Pack */}
      <div className="mt-6 bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs text-slate-500">One-Time Non-Expiring Pack · Quarterly Tax Prep</div>
          <h3 className="mt-1 text-base font-bold text-slate-900">
            Pay-As-You-Go 100 Page Pack —{' '}
            <span className="font-mono text-teal-800">{currency === 'INR' ? '₹499' : '$9'}</span>
          </h3>
          <p className="mt-1 text-xs text-slate-600">
            No monthly subscription. Credits never expire and work across all formats including Tally XML and QBO.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            handleChoose({
              id: 'payg',
              name: 'Pay-As-You-Go 100 Pack',
              audience: 'Quarterly Tax Prep',
              usdMonthly: 9,
              inrMonthly: 499,
              pagesLabel: '100 non-expiring pages',
              creditsGranted: 100,
              features: [],
            })
          }
          className="px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {isSignedIn ? 'Add 100 PAYG Credits' : 'Sign In for PAYG Pack'}
        </button>
      </div>
    </div>
  );
}
