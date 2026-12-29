import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { api, type EvidenceExplorerResponse } from '../lib/api';
import { formatCurrency } from '../lib/format';
import { DecisionText } from '../components/DecisionLabel';

type DatasetTab = 'offers' | 'bills' | 'pastCases' | 'newEvidence';

export function EvidenceExplorerPage({
  onOpenCase,
}: {
  onOpenCase: (caseId: string) => void;
}) {
  const [data, setData] = useState<EvidenceExplorerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<DatasetTab>('offers');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let active = true;
    api
      .getEvidenceCatalog()
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load datasets.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const q = search.trim().toLowerCase();

  const filteredOffers = useMemo(
    () =>
      (data?.offers ?? []).filter(
        (o) => !q || `${o.offerId} ${o.merchantName} ${o.title} ${o.city}`.toLowerCase().includes(q)
      ),
    [data, q]
  );

  const filteredBills = useMemo(
    () =>
      (data?.bills ?? []).filter(
        (b) =>
          !q ||
          `${b.billId} ${b.merchantName} ${b.orderType} ${b.posSyncNote}`.toLowerCase().includes(q)
      ),
    [data, q]
  );

  const filteredPast = useMemo(
    () =>
      (data?.pastCases ?? []).filter(
        (p) =>
          !q ||
          `${p.caseId} ${p.merchantName} ${p.issueType} ${p.summary}`.toLowerCase().includes(q)
      ),
    [data, q]
  );

  const filteredNew = useMemo(
    () =>
      (data?.newEvidence ?? []).filter(
        (n) =>
          !q ||
          `${n.evidenceId} ${n.title} ${n.sourceType} ${n.summary}`.toLowerCase().includes(q)
      ),
    [data, q]
  );

  return (
    <div className="space-y-6 fd-animate-rise">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-50">
          Evidence explorer
        </h1>
        <p className="mt-1.5 text-sm text-slate-400">
          Inspect all four independent fictional datasets queried by FairDeal AI investigation tools.
        </p>
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap gap-1 p-1 bg-slate-950/70 border border-slate-800/80 rounded-md">
          {(
            [
              { id: 'offers', label: `Offers (${data?.offers.length ?? 0})` },
              { id: 'bills', label: `Bills (${data?.bills.length ?? 0})` },
              { id: 'pastCases', label: `Past cases (${data?.pastCases.length ?? 0})` },
              { id: 'newEvidence', label: `New evidence (${data?.newEvidence.length ?? 0})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                tab === item.id
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : 'text-slate-400 border border-transparent hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search records..."
            className="w-full h-9 pl-9 pr-3 text-sm bg-slate-950/70 border border-slate-700/80 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/70 focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>
      </div>

      {error ? (
        <div className="fd-surface border-rose-500/30 rounded-lg p-5 text-sm text-rose-300">
          {error}
        </div>
      ) : null}

      <div className="fd-surface rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-8 animate-pulse space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-14 bg-slate-800/60 rounded" />
            ))}
          </div>
        ) : null}

        {!loading && tab === 'offers' ? (
          <div className="divide-y divide-slate-800/60">
            {filteredOffers.map((o) => (
              <div
                key={o.offerId}
                className="p-5 grid grid-cols-1 lg:grid-cols-4 gap-4 text-sm hover:bg-slate-800/25 transition-colors"
              >
                <div className="lg:col-span-2 space-y-1">
                  <div className="font-mono text-xs text-emerald-400">
                    {o.offerId} · {o.merchantName} · {o.city}
                  </div>
                  <div className="font-semibold text-slate-100">{o.title}</div>
                  <p className="text-xs text-slate-400 leading-relaxed">{o.termsSummary}</p>
                </div>
                <div className="space-y-0.5 text-xs">
                  <div className="text-slate-400">Min spend / Max discount</div>
                  <div className="font-mono text-slate-100 tabular-nums">
                    {formatCurrency(o.minimumSpend, o.currency)} /{' '}
                    {formatCurrency(o.maxDiscountAmount, o.currency)}
                  </div>
                  <div className="text-slate-400">
                    Excludes: {o.excludedCategories.join(', ') || 'None'}
                  </div>
                </div>
                <div className="space-y-0.5 text-xs">
                  <div className="text-slate-400">Validity window</div>
                  <div className="font-mono text-slate-100 tabular-nums">
                    {o.validFrom} to {o.validUntil}
                  </div>
                  <div className="text-slate-400">
                    {o.validHours.start}–{o.validHours.end} · {o.validDays.length} days/wk
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {!loading && tab === 'bills' ? (
          <div className="divide-y divide-slate-800/60">
            {filteredBills.map((b) => (
              <div
                key={b.billId}
                className="p-5 grid grid-cols-1 lg:grid-cols-4 gap-4 text-sm hover:bg-slate-800/25 transition-colors"
              >
                <div className="lg:col-span-2 space-y-1">
                  <div className="font-mono text-xs text-emerald-400">
                    {b.billId} · {b.merchantName} · {b.orderType}
                  </div>
                  <div className="font-mono text-xs text-slate-300 tabular-nums">
                    {b.transactionTimestamp} ({b.dayOfWeek})
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">{b.posSyncNote}</p>
                </div>
                <div className="space-y-0.5 text-xs">
                  <div className="text-slate-400">Subtotal / Tax / Service</div>
                  <div className="font-mono text-slate-200 tabular-nums">
                    {formatCurrency(b.subtotal, b.currency)} /{' '}
                    {formatCurrency(b.taxAmount, b.currency)} /{' '}
                    {formatCurrency(b.serviceCharge, b.currency)}
                  </div>
                  <div className="text-slate-400">
                    Total paid:{' '}
                    <span className="font-mono text-slate-100">
                      {formatCurrency(b.totalPaid, b.currency)}
                    </span>
                  </div>
                </div>
                <div className="space-y-0.5 text-xs">
                  <div className="text-slate-400">Integrity flags</div>
                  <div className="text-slate-200">
                    Receipt complete: {b.receiptComplete ? 'Yes' : 'No'}
                  </div>
                  <div className="text-slate-200">
                    Duplicate flag: {b.duplicateCheckFlag ? 'Yes' : 'No'}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {b.receiptHash ?? 'No hash'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {!loading && tab === 'pastCases' ? (
          <div className="divide-y divide-slate-800/60">
            {filteredPast.map((p) => (
              <div
                key={p.caseId}
                className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4 hover:bg-slate-800/25 transition-colors"
              >
                <div className="space-y-1 max-w-3xl">
                  <div className="font-mono text-xs text-slate-400">
                    {p.caseId} · {p.merchantName} · {p.issueType} · {p.resolvedDate}
                  </div>
                  <div className="text-sm font-medium text-slate-100">{p.summary}</div>
                  <div className="text-xs text-slate-400">Key factor: {p.keyFactor}</div>
                </div>
                <DecisionText decision={p.decision} />
              </div>
            ))}
          </div>
        ) : null}

        {!loading && tab === 'newEvidence' ? (
          <div className="divide-y divide-slate-800/60">
            {filteredNew.map((n) => (
              <div
                key={n.evidenceId}
                className="p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-4 hover:bg-slate-800/25 transition-colors"
              >
                <div className="space-y-1 max-w-3xl">
                  <div className="font-mono text-xs text-emerald-400">
                    {n.evidenceId} · {n.sourceType} · Reliability: {n.reliability} · Submitted by{' '}
                    {n.submittedBy}
                  </div>
                  <div className="text-sm font-semibold text-slate-100">{n.title}</div>
                  <p className="text-xs text-slate-300 leading-relaxed">{n.summary}</p>
                  <p className="text-xs text-slate-400">{n.contradictsOrClarifies}</p>
                </div>
                {n.suggestedCaseId ? (
                  <button
                    type="button"
                    onClick={() => onOpenCase(n.suggestedCaseId!)}
                    className="px-3 py-1.5 text-xs font-medium text-emerald-300 bg-emerald-500/12 border border-emerald-500/25 hover:bg-emerald-500/20 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Open {n.suggestedCaseId}
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
