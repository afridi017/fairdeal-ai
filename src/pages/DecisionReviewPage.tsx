import { useMemo, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { DisputeCase } from '../../shared/types';
import { formatCurrency, formatDateTime, priorityLabel, statusLabel } from '../lib/format';
import { ConfidenceBar } from '../components/ConfidenceBar';
import { DecisionText } from '../components/DecisionLabel';

export function DecisionReviewPage({
  cases,
  onOpenCase,
  embedded = false,
}: {
  cases: DisputeCase[];
  onOpenCase: (caseId: string) => void;
  embedded?: boolean;
}) {
  const [bucket, setBucket] = useState<'pending' | 'escalated' | 'resolved'>('pending');

  const counts = useMemo(
    () => ({
      pending: cases.filter((c) => c.status === 'AWAITING_APPROVAL').length,
      escalated: cases.filter((c) => c.status === 'HUMAN_REVIEW_REQUESTED').length,
      resolved: cases.filter((c) => c.status === 'RESOLVED').length,
    }),
    [cases]
  );

  const visibleCases = useMemo(() => {
    if (bucket === 'pending') return cases.filter((c) => c.status === 'AWAITING_APPROVAL');
    if (bucket === 'escalated') return cases.filter((c) => c.status === 'HUMAN_REVIEW_REQUESTED');
    return cases.filter((c) => c.status === 'RESOLVED');
  }, [cases, bucket]);

  return (
    <div className="space-y-5">
      {!embedded ? (
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-50">Decision review queue</h1>
          <p className="mt-1 text-sm text-slate-400 max-w-2xl">
            Explicit human sign-off station for agent recommendations, conflicted escalations, and completed trust decisions.
          </p>
        </div>
      ) : null}

      <div className="inline-flex flex-wrap gap-1 p-1 bg-slate-900/90 border border-slate-800 rounded-md">
        <button
          type="button"
          onClick={() => setBucket('pending')}
          className={`px-4 py-2 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
            bucket === 'pending'
              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
              : 'text-slate-400 border border-transparent hover:text-slate-100'
          }`}
        >
          Awaiting approval ({counts.pending})
        </button>
        <button
          type="button"
          onClick={() => setBucket('escalated')}
          className={`px-4 py-2 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
            bucket === 'escalated'
              ? 'bg-amber-500/15 text-amber-300 border border-amber-500/25'
              : 'text-slate-400 border border-transparent hover:text-slate-100'
          }`}
        >
          Escalated / conflicted ({counts.escalated})
        </button>
        <button
          type="button"
          onClick={() => setBucket('resolved')}
          className={`px-4 py-2 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
            bucket === 'resolved'
              ? 'bg-slate-700/60 text-slate-100 border border-slate-600/60'
              : 'text-slate-400 border border-transparent hover:text-slate-100'
          }`}
        >
          Resolved ({counts.resolved})
        </button>
      </div>

      <div className="fd-surface rounded-lg overflow-hidden">
        {visibleCases.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <ShieldCheck className="h-6 w-6 text-slate-600 mx-auto" />
            <div className="text-sm font-medium text-slate-200">
              No cases in this review queue
            </div>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Run investigations inside the Investigation Workspace to populate awaiting-approval recommendations.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/70">
            {visibleCases.map((item) => {
              const lastHuman = item.humanActions[0];
              return (
                <div
                  key={item.caseId}
                  onClick={() => onOpenCase(item.caseId)}
                  className="p-5 hover:bg-slate-800/35 transition-colors cursor-pointer flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-400 tabular-nums">
                      <span className="font-semibold text-emerald-400">{item.caseId}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.merchantName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{priorityLabel(item.priority)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{statusLabel(item.status)}</span>
                    </div>
                    <h2 className="text-base font-semibold text-slate-100">{item.title}</h2>
                    {item.latestInvestigation?.reasoningSummary ? (
                      <p className="text-xs text-slate-400 max-w-3xl leading-relaxed line-clamp-2">
                        {item.latestInvestigation.reasoningSummary}
                      </p>
                    ) : null}
                    {lastHuman ? (
                      <div className="text-xs text-slate-400">
                        Last human action: <strong className="text-slate-200">{lastHuman.reviewerName}</strong> ({lastHuman.type.replace('_', ' ')}) · {formatDateTime(lastHuman.timestamp)}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-6 shrink-0">
                    <div className="text-right">
                      <div className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                        {formatCurrency(item.customerClaimAmount, item.currency)}
                      </div>
                      <DecisionText decision={item.currentDecision} />
                    </div>
                    <ConfidenceBar
                      compact
                      confidence={item.currentConfidence}
                      decision={item.currentDecision}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
