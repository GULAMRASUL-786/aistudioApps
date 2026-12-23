import { Check, Lock, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { SupportedBankSpec } from '../types/ledger';
import { SUPPORTED_BANKS } from '../utils/ledgerParser';

interface SupportedBanksViewProps {
  onLoadBankSample: (sampleId: 'hdfc_india' | 'chase_us' | 'sbi_india') => void;
}

type RegionFilter = 'All' | SupportedBankSpec['region'];

const REGIONS: RegionFilter[] = ['All', 'India', 'United States', 'United Kingdom & Europe', 'APAC'];

export function SupportedBanksView({ onLoadBankSample }: SupportedBanksViewProps) {
  const [region, setRegion] = useState<RegionFilter>('All');
  const [query, setQuery] = useState('');

  const filteredBanks = useMemo(() => {
    return SUPPORTED_BANKS.filter((bank) => {
      if (region !== 'All' && bank.region !== region) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        return (
          bank.name.toLowerCase().includes(q) ||
          bank.layoutNotes.toLowerCase().includes(q) ||
          bank.accountTypes.some((t) => t.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [region, query]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Supported Banks &amp; Sample Statements
          </h1>
          <p className="mt-2 text-sm text-slate-600 max-w-2xl">
            Pre-tuned table schemas and multimodal OCR handle regional quirks including multi-line UPI narrations, Indian lakhs/crores commas, Cr/Dr suffixes, and password-protected PDFs.
          </p>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search bank or format..."
            aria-label="Search supported banks"
            className="pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700 w-64"
          />
        </div>
      </div>

      {/* Region Segmented Filter */}
      <div className="mt-6 flex flex-wrap gap-1.5 p-1 bg-slate-100 rounded-lg w-fit">
        {REGIONS.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setRegion(r)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              region === r ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {r}
          </button>
        ))}
      </div>

      <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredBanks.map((bank) => (
          <article
            key={bank.id}
            className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between"
          >
            <div>
              <div className="text-xs text-slate-500">
                <span>{bank.region}</span>
                <span aria-hidden="true"> · </span>
                <span>{bank.accountTypes.join(', ')}</span>
              </div>
              <h2 className="mt-1.5 text-base font-bold text-slate-900">{bank.name}</h2>
              <p className="mt-2 text-xs text-slate-600 leading-relaxed">{bank.layoutNotes}</p>

              <div className="mt-4 pt-3 border-t border-slate-100 space-y-1.5 text-xs text-slate-600">
                <div className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                  <span>Digital &amp; Scanned OCR supported</span>
                </div>
                <div className="flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span>
                    {bank.supportsPasswordPdf ? 'In-memory Password PDF unlock' : 'Standard unlocked PDF & scans'}
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-5">
              <button
                type="button"
                onClick={() => onLoadBankSample(bank.sampleId ?? 'hdfc_india')}
                className="w-full py-2 px-3 text-xs font-semibold text-teal-900 bg-teal-50 border border-teal-200 rounded-lg hover:bg-teal-100 transition-colors cursor-pointer"
              >
                Open Sample in Converter
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
