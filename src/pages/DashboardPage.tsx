import { ArrowRight, RefreshCw, ShieldCheck } from 'lucide-react';
import type { DashboardResponse, DecisionType, DisputeCase } from '../../shared/types';
import {
  decisionBarClass,
  decisionLabel,
  formatCurrency,
  formatDateTime,
  priorityLabel,
  statusLabel,
} from '../lib/format';
import { ConfidenceBar } from '../components/ConfidenceBar';
import { DecisionText } from '../components/DecisionLabel';

const DECISION_ORDER: Array<DecisionType | 'UNINVESTIGATED'> = [
  'ELIGIBLE',
  'NOT_ELIGIBLE',
  'NEEDS_HUMAN_REVIEW',
  'INSUFFICIENT_EVIDENCE',
  'UNINVESTIGATED',
];

export function DashboardPage({
  data,
  cases,
  loading,
  error,
  onRetry,
  onOpenCase,
  onNavigateDisputes,
  onNavigateAudit,
}: {
  data: DashboardResponse | null;
  cases: DisputeCase[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onOpenCase: (caseId: string) => void;
  onNavigateDisputes: () => void;
  onNavigateAudit: () => void;
}) {
  if (loading && !data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-28 fd-surface rounded-lg" />
          ))}
        </div>
        <div className="h-72 fd-surface rounded-lg" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="fd-surface border-rose-500/30 rounded-lg p-6 max-w-xl">
        <h2 className="text-base font-semibold text-slate-50">Unable to load overview</h2>
        <p className="mt-1 text-sm text-rose-300">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#052016] bg-emerald-400 rounded-md hover:bg-emerald-300 transition-colors cursor-pointer"
        >
          <RefreshCw className="h-4 w-4" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  if (!data) return null;

  const { summary, decisionBreakdown, priorityQueue, recentAuditLogs } = data;
  const totalForBars = Math.max(1, summary.totalDisputes);

  const metrics = [
    {
      label: 'Total disputes',
      value: summary.totalDisputes,
      detail: `${summary.investigated} investigated · ${summary.uninvestigated} uninvestigated`,
      tone: 'text-slate-50',
    },
    {
      label: 'Pending reviews',
      value: summary.pendingReviews,
      detail: `${summary.awaitingApproval} awaiting approval · ${summary.escalatedForReview} escalated`,
      tone: 'text-amber-300',
    },
    {
      label: 'Approved recommendations',
      value: summary.approvedRecommendations,
      detail: `${summary.approvedRecommendations} of ${summary.resolved} resolved with sign-off`,
      tone: 'text-emerald-400',
    },
    {
      label: 'Rejected recommendations',
      value: summary.rejectedRecommendations,
      detail: `${summary.humanOverridden} human-overridden of ${summary.resolved} resolved`,
      tone: 'text-rose-400',
    },
  ];

  return (
    <div className="space-y-8 fd-animate-rise">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-50 text-balance">
            Dispute resolution overview
          </h1>
          <p className="mt-1.5 text-sm text-slate-400 max-w-2xl">
            Monitor multi-source offer investigations, conflicting evidence flags, and human-approved outcomes across Bogo Liv disputes.
          </p>
        </div>
        <button
          type="button"
          onClick={onNavigateDisputes}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#052016] bg-emerald-400 hover:bg-emerald-300 rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>View disputes</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* KPI Strip */}
      <section
        aria-label="Key metrics"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 fd-surface rounded-lg overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-slate-800/80"
      >
        {metrics.map((metric) => (
          <div key={metric.label} className="p-6 flex flex-col justify-between gap-2.5">
            <span className="text-xs font-medium text-slate-400">{metric.label}</span>
            <span className={`font-mono text-3xl font-semibold tracking-tight tabular-nums ${metric.tone}`}>
              {metric.value}
            </span>
            <span className="text-xs text-slate-400 tabular-nums">{metric.detail}</span>
          </div>
        ))}
      </section>

      {/* Main 2-column content */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        {/* Priority queue */}
        <section className="xl:col-span-2 fd-surface rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-800/80 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-100">Active priority queue</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Unresolved disputes ordered by urgency. Click any row to open the Investigation Workspace.
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateDisputes}
              className="text-xs font-medium text-emerald-400 hover:text-emerald-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              See all
            </button>
          </div>

          {priorityQueue.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-400">
              All active disputes have been resolved by human reviewers.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400 bg-slate-900/50">
                    <th className="py-3 pl-6 pr-3">Case</th>
                    <th className="py-3 px-3">Merchant</th>
                    <th className="py-3 px-3">Recommendation</th>
                    <th className="py-3 px-3 text-right">Claim</th>
                    <th className="py-3 pl-3 pr-6 text-right">Confidence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-sm">
                  {priorityQueue.map((item) => (
                    <tr
                      key={item.caseId}
                      onClick={() => onOpenCase(item.caseId)}
                      className="hover:bg-slate-800/40 transition-colors duration-150 cursor-pointer"
                    >
                      <td className="py-3.5 pl-6 pr-3 align-top">
                        <div className="font-mono text-xs font-medium text-emerald-400 tabular-nums">
                          {item.caseId}
                        </div>
                        <div className="text-slate-100 font-medium line-clamp-1 max-w-[260px] mt-0.5">
                          {item.title}
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          {priorityLabel(item.priority)} · {statusLabel(item.status)}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 align-top whitespace-nowrap">
                        <div className="text-slate-200">{item.merchantName}</div>
                        <div className="text-xs text-slate-400">{item.customerName}</div>
                      </td>
                      <td className="py-3.5 px-3 align-top">
                        <DecisionText decision={item.currentDecision} />
                        {item.investigationHistory.length > 1 ? (
                          <div className="text-[11px] font-mono text-emerald-300 mt-0.5 tabular-nums">
                            Revised · v{item.investigationHistory.length}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3.5 px-3 align-top text-right font-mono text-xs text-slate-200 whitespace-nowrap tabular-nums">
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
        </section>

        {/* Right column */}
        <div className="space-y-6">
          <section className="fd-surface rounded-lg p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-100">Outcome distribution</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Live breakdown across {summary.totalDisputes} disputes · {summary.reEvaluatedCount} revised.
              </p>
            </div>
            <div className="space-y-3.5">
              {DECISION_ORDER.map((key) => {
                const count = decisionBreakdown[key] ?? 0;
                const pct = Math.round((count / totalForBars) * 100);
                const label =
                  key === 'UNINVESTIGATED' ? 'Pending investigation' : decisionLabel(key);
                return (
                  <div key={key} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-300">{label}</span>
                      <span className="font-mono text-slate-400 tabular-nums">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full bg-slate-800/90 rounded-sm overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${decisionBarClass(key)}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="fd-surface rounded-lg p-6 space-y-3">
            <div className="flex items-center gap-2 text-slate-100">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-semibold">Trust guardrails active</h2>
            </div>
            <ul className="space-y-2 text-xs text-slate-300 leading-relaxed">
              <li>Critical evidence conflicts route straight to human review</li>
              <li>No automatic refunds, credits, or wallet transfers</li>
              <li>No automated customer or merchant communications</li>
              <li>All tool inputs, outputs, and decisions logged immutably</li>
            </ul>
          </section>
        </div>
      </div>

      {/* Recent activity */}
      <section className="fd-surface rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800/80 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Recent activity</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Latest tool executions, re-evaluations, evidence attachments, and human sign-offs.
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateAudit}
            className="text-xs font-medium text-emerald-400 hover:text-emerald-300 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Full activity logs
          </button>
        </div>
        <div className="divide-y divide-slate-800/60">
          {recentAuditLogs.length === 0 ? (
            <div className="p-6 text-sm text-slate-400">No activity recorded yet.</div>
          ) : (
            recentAuditLogs.map((entry) => (
              <div
                key={entry.id}
                className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm hover:bg-slate-800/25 transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-slate-100 leading-snug">{entry.summary}</div>
                  <div className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
                    {entry.actor} · {entry.action.replaceAll('_', ' ')}
                    {entry.caseId ? ` · ${entry.caseId}` : ''}
                  </div>
                </div>
                <div className="text-xs text-slate-500 font-mono whitespace-nowrap shrink-0 tabular-nums">
                  {formatDateTime(entry.timestamp)}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
