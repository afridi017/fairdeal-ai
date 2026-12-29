import { useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import type { DisputeCase } from '../../shared/types';
import {
  formatCurrency,
  formatShortDate,
  issueTypeLabel,
  priorityLabel,
  statusLabel,
} from '../lib/format';
import { ConfidenceBar } from '../components/ConfidenceBar';
import { DecisionText } from '../components/DecisionLabel';
import { DecisionReviewPage } from './DecisionReviewPage';

export function DisputesPage({
  cases,
  loading,
  error,
  onRetry,
  onOpenCase,
}: {
  cases: DisputeCase[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onOpenCase: (caseId: string) => void;
}) {
  const [viewMode, setViewMode] = useState<'all' | 'review'>('all');
  const [search, setSearch] = useState('');
  const [decisionFilter, setDecisionFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');

  const reviewCount = useMemo(
    () =>
      cases.filter(
        (c) => c.status === 'AWAITING_APPROVAL' || c.status === 'HUMAN_REVIEW_REQUESTED'
      ).length,
    [cases]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cases.filter((c) => {
      if (q) {
        const hay = `${c.caseId} ${c.title} ${c.merchantName} ${c.customerName} ${c.offerId} ${c.billId} ${c.issueType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (decisionFilter !== 'ALL') {
        if (decisionFilter === 'UNINVESTIGATED' && c.currentDecision !== null) return false;
        if (decisionFilter !== 'UNINVESTIGATED' && c.currentDecision !== decisionFilter) return false;
      }
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (priorityFilter !== 'ALL' && c.priority !== priorityFilter) return false;
      return true;
    });
  }, [cases, search, decisionFilter, statusFilter, priorityFilter]);

  return (
    <div className="space-y-6 fd-animate-rise">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-50">
            Disputes
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Search, filter, and review all offer dispute cases or switch straight to the human approval queue.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="inline-flex p-1 bg-slate-900/90 border border-slate-800 rounded-md">
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'all'
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                  : 'text-slate-400 border border-transparent hover:text-slate-100'
              }`}
            >
              All disputes ({cases.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('review')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                viewMode === 'review'
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                  : 'text-slate-400 border border-transparent hover:text-slate-100'
              }`}
            >
              Review queue ({reviewCount})
            </button>
          </div>

          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-900/90 border border-slate-800 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {viewMode === 'review' ? (
        <DecisionReviewPage embedded cases={cases} onOpenCase={onOpenCase} />
      ) : (
        <>
          {/* Filter toolbar */}
          <div className="fd-surface rounded-lg p-4 flex flex-col lg:flex-row gap-3">
            <div className="relative flex-1 min-w-0">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by case ID, customer, merchant, offer, or bill..."
                className="w-full h-10 pl-9 pr-3 text-sm bg-slate-950/70 border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-400/70 focus:border-emerald-500"
              />
            </div>

            <div className="flex flex-wrap sm:flex-nowrap gap-2.5">
              <select
                aria-label="Filter by decision"
                value={decisionFilter}
                onChange={(e) => setDecisionFilter(e.target.value)}
                className="h-10 px-3 text-sm bg-slate-950/70 border border-slate-800 rounded-md text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-400/70"
              >
                <option value="ALL">All decisions</option>
                <option value="UNINVESTIGATED">Pending investigation</option>
                <option value="ELIGIBLE">Eligible</option>
                <option value="NOT_ELIGIBLE">Not eligible</option>
                <option value="NEEDS_HUMAN_REVIEW">Needs human review</option>
                <option value="INSUFFICIENT_EVIDENCE">Insufficient evidence</option>
              </select>

              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-10 px-3 text-sm bg-slate-950/70 border border-slate-800 rounded-md text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-400/70"
              >
                <option value="ALL">All statuses</option>
                <option value="OPEN">Open</option>
                <option value="AWAITING_APPROVAL">Awaiting approval</option>
                <option value="HUMAN_REVIEW_REQUESTED">Escalated for review</option>
                <option value="RESOLVED">Resolved</option>
              </select>

              <select
                aria-label="Filter by priority"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="h-10 px-3 text-sm bg-slate-950/70 border border-slate-800 rounded-md text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-400/70"
              >
                <option value="ALL">All priorities</option>
                <option value="CRITICAL">Critical</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </select>
            </div>
          </div>

          {error ? (
            <div className="fd-surface border-rose-500/30 rounded-lg p-5 text-sm text-rose-300">
              {error}
            </div>
          ) : null}

          <div className="fd-surface rounded-lg overflow-hidden">
            <div className="px-6 py-3 border-b border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
              <span className="tabular-nums">
                Showing {filtered.length} of {cases.length} disputes
              </span>
              {search || decisionFilter !== 'ALL' || statusFilter !== 'ALL' || priorityFilter !== 'ALL' ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setDecisionFilter('ALL');
                    setStatusFilter('ALL');
                    setPriorityFilter('ALL');
                  }}
                  className="text-emerald-400 hover:text-emerald-300 font-medium cursor-pointer"
                >
                  Clear filters
                </button>
              ) : null}
            </div>

            {loading && cases.length === 0 ? (
              <div className="p-8 space-y-3 animate-pulse">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-12 bg-slate-800/50 rounded" />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-medium text-slate-100">No disputes match these filters</p>
                <p className="text-xs text-slate-400">
                  Clear your search query or choose a broader filter.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800/80 bg-slate-900/50 text-xs font-medium text-slate-400">
                      <th className="py-3 pl-6 pr-3">Case / Issue</th>
                      <th className="py-3 px-3">Customer & Merchant</th>
                      <th className="py-3 px-3">Linked IDs</th>
                      <th className="py-3 px-3">Recommendation</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3 text-right">Claim</th>
                      <th className="py-3 pl-3 pr-6 text-right">Confidence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-sm">
                    {filtered.map((item) => (
                      <tr
                        key={item.caseId}
                        onClick={() => onOpenCase(item.caseId)}
                        className="hover:bg-slate-800/40 transition-colors duration-150 cursor-pointer"
                      >
                        <td className="py-3.5 pl-6 pr-3 align-top">
                          <div className="font-mono text-xs font-medium text-emerald-400 tabular-nums">
                            {item.caseId}
                          </div>
                          <div className="font-medium text-slate-100 max-w-[260px] line-clamp-1 mt-0.5">
                            {item.title}
                          </div>
                          <div className="text-xs text-slate-400 mt-0.5">
                            {issueTypeLabel(item.issueType)} · {priorityLabel(item.priority)}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 align-top whitespace-nowrap">
                          <div className="text-slate-100">{item.merchantName}</div>
                          <div className="text-xs text-slate-400">{item.customerName}</div>
                        </td>
                        <td className="py-3.5 px-3 align-top font-mono text-xs text-slate-300 whitespace-nowrap tabular-nums">
                          <div>{item.offerId}</div>
                          <div className="text-slate-500">{item.billId}</div>
                        </td>
                        <td className="py-3.5 px-3 align-top">
                          <DecisionText decision={item.currentDecision} />
                          {item.investigationHistory.length > 1 ? (
                            <div className="text-[11px] text-emerald-300 mt-0.5 font-mono tabular-nums">
                              Revised · v{item.investigationHistory.length}
                            </div>
                          ) : null}
                        </td>
                        <td className="py-3.5 px-3 align-top whitespace-nowrap">
                          <div className="text-xs font-medium text-slate-200">
                            {statusLabel(item.status)}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                            {formatShortDate(item.createdAt)}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 align-top text-right font-mono text-xs text-slate-100 whitespace-nowrap tabular-nums">
                          {formatCurrency(item.customerClaimAmount, item.currency)}
                        </td>
                        <td className="py-3.5 pl-3 pr-6 align-top text-right">
                          <ConfidenceBar
                            compact
                            confidence={item.currentConfidence}
                            decision={item.currentDecision}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
