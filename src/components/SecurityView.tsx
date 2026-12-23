import { Clock, Cpu, Lock, ShieldCheck } from 'lucide-react';
import { useState } from 'react';

export function SecurityView() {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-10">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-center">
          <p className="text-xs font-medium text-teal-800">Financial Privacy Architecture</p>
          <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
            Strict 24-hour auto-deletion and zero-retention document handling
          </h1>
          <p className="mt-3 text-sm text-slate-600 leading-relaxed">
            Accountants and borrowers never entrust raw bank statements to tools that train on or archive financial PDFs. LedgerParse processes uploads purely in ephemeral memory and purges all conversion metadata automatically within 24 hours.
          </p>
        </div>

        <div className="lg:col-span-6 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 min-h-[240px] flex items-center justify-center">
          {!imgFailed ? (
            <img
              src="/src/assets/images/security_architecture_desk_1797568136547.jpg"
              alt="Clean modern financial workspace representing LedgerParse zero-retention data handling"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover lg:h-full"
            />
          ) : (
            <div className="p-8 text-center">
              <ShieldCheck className="w-8 h-8 text-teal-700 mx-auto" />
              <div className="mt-2 text-sm font-semibold text-slate-800">
                Zero-Retention Financial Processing
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <article className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="w-9 h-9 rounded-lg bg-teal-50 text-teal-800 flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
          <h2 className="mt-4 text-base font-bold text-slate-900">01. Guaranteed 24-Hour Auto-Deletion</h2>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            Raw PDFs and scanned images are processed in RAM and discarded immediately after structured JSON returns. Lightweight job audit entries carry a database-enforced <span className="font-mono text-xs">expiresAt</span> deadline 24 hours from creation and can be purged immediately with one click.
          </p>
        </article>

        <article className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="w-9 h-9 rounded-lg bg-teal-50 text-teal-800 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h2 className="mt-4 text-base font-bold text-slate-900">02. Zero AI Training &amp; Stateless Calls</h2>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            Server-side extraction calls execute with <span className="font-mono text-xs">store: false</span> so financial statements are never persisted in upstream model session logs or used for training.
          </p>
        </article>

        <article className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="w-9 h-9 rounded-lg bg-teal-50 text-teal-800 flex items-center justify-center">
            <Cpu className="w-5 h-5" />
          </div>
          <h2 className="mt-4 text-base font-bold text-slate-900">03. 100% Browser-Local Tesseract OCR Option</h2>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            Need air-gapped confidentiality? Select Fast Local Tesseract OCR on the Converter tab to unlock PDFs and recognize scanned tables strictly inside your browser without transmitting any bytes over the network.
          </p>
        </article>

        <article className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="w-9 h-9 rounded-lg bg-teal-50 text-teal-800 flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <h2 className="mt-4 text-base font-bold text-slate-900">04. In-Memory Password Decryption</h2>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            Passwords entered for locked HDFC, SBI, ICICI, or Axis statements are never logged, stored, or sent to external servers—decryption happens transiently in browser memory.
          </p>
        </article>
      </div>
    </div>
  );
}
