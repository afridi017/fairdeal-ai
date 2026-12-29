import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  FilePlus2,
  GitCompareArrows,
  HelpCircle,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { DecisionType, NewEvidenceItem } from '../../shared/types';
import { api, type CaseDetailResponse } from '../lib/api';
import {
  decisionLabel,
  formatCurrency,
  formatDateTime,
  issueTypeLabel,
  priorityLabel,
  statusLabel,
} from '../lib/format';
import { ConfidenceBar } from '../components/ConfidenceBar';
import { CheckStatusText, DecisionText } from '../components/DecisionLabel';

type EvidenceTab = 'offer' | 'bill' | 'past' | 'attached';

const WORKFLOW_STEPS = [
  { id: 'A', label: 'Complaint' },
  { id: 'B', label: 'Plan' },
  { id: 'C', label: 'Offer terms' },
  { id: 'D', label: 'Bill record' },
  { id: 'E', label: 'Past cases' },
  { id: 'F', label: 'Policy checks' },
  { id: 'G', label: 'Recommendation' },
  { id: 'H', label: 'Conflicts & gaps' },
  { id: 'I', label: 'Human approval' },
  { id: 'J', label: 'Re-evaluation' },
];

const DARK_INPUT_CLASS =
  'w-full h-9 px-3 text-xs bg-slate-950/70 border border-slate-700/80 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/70 focus:ring-2 focus:ring-emerald-500/20';

const DARK_TEXTAREA_CLASS =
  'w-full px-3 py-2 text-xs bg-slate-950/70 border border-slate-700/80 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/70 focus:ring-2 focus:ring-emerald-500/20';

const DARK_SELECT_CLASS =
  'w-full h-9 px-2.5 text-xs bg-slate-950/70 border border-slate-700/80 rounded-md text-slate-100 focus:outline-none focus:border-emerald-500/70 focus:ring-2 focus:ring-emerald-500/20';

export function WorkspacePage({
  caseId,
  allCaseIds,
  onSelectCase,
  onBackToList,
  onCaseMutated,
}: {
  caseId: string;
  allCaseIds: Array<{ caseId: string; title: string; merchantName: string }>;
  onSelectCase: (id: string) => void;
  onBackToList: () => void;
  onCaseMutated: () => void;
}) {
  const [detail, setDetail] = useState<CaseDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [investigating, setInvestigating] = useState(false);
  const [reevaluating, setReevaluating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Evidence attachment state
  const [evidenceMode, setEvidenceMode] = useState<'preset' | 'custom'>('preset');
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [attaching, setAttaching] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customSourceType, setCustomSourceType] =
    useState<NewEvidenceItem['sourceType']>('POS_SETTLEMENT');
  const [customSubmitter, setCustomSubmitter] =
    useState<NewEvidenceItem['submittedBy']>('Merchant');
  const [customReliability, setCustomReliability] =
    useState<NewEvidenceItem['reliability']>('HIGH');
  const [customSummary, setCustomSummary] = useState('');

  // Human approval state
  const [reviewerName, setReviewerName] = useState('');
  const [reviewerRole, setReviewerRole] = useState('Trust Analyst');
  const [overrideDecision, setOverrideDecision] = useState<string>('MATCH_AGENT');
  const [approvalNotes, setApprovalNotes] = useState('');
  const [submittingApproval, setSubmittingApproval] = useState(false);
  const [showEscalateForm, setShowEscalateForm] = useState(false);
  const [escalateReason, setEscalateReason] = useState('');

  // Source inspector & toggles
  const [evidenceTab, setEvidenceTab] = useState<EvidenceTab>('offer');
  const [highlightedSourceId, setHighlightedSourceId] = useState<string | null>(null);
  const [expandedAuditStep, setExpandedAuditStep] = useState<number | null>(null);
  const [showStructuredJson, setShowStructuredJson] = useState(false);
  const [showAllRules, setShowAllRules] = useState(true);

  async function loadDetail(targetId: string) {
    setLoading(true);
    setLoadError(null);
    setActionError(null);
    try {
      const res = await api.getCaseDetail(targetId);
      setDetail(res);
      setSelectedPresetId(res.availableEvidence[0]?.evidenceId ?? '');
      setOverrideDecision('MATCH_AGENT');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load case details.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDetail(caseId);
    setActionNotice(null);
    setShowEscalateForm(false);
    setHighlightedSourceId(null);
    setExpandedAuditStep(null);
    setShowStructuredJson(false);
  }, [caseId]);

  async function handleInvestigate() {
    setInvestigating(true);
    setActionError(null);
    setActionNotice(null);
    try {
      await api.investigateCase(caseId);
      await loadDetail(caseId);
      onCaseMutated();
      setActionNotice(
        'Investigation completed using independent evidence tools. Human approval is required before closing.'
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Investigation failed.');
    } finally {
      setInvestigating(false);
    }
  }

  async function handleAttachEvidence(e: React.FormEvent) {
    e.preventDefault();
    setAttaching(true);
    setActionError(null);
    setActionNotice(null);
    try {
      if (evidenceMode === 'preset') {
        if (!selectedPresetId) {
          throw new Error('Select an evidence record to attach.');
        }
        const res = await api.attachEvidence(caseId, { evidenceId: selectedPresetId });
        setActionNotice(
          `Attached ${res.attachedEvidence.evidenceId}. Run Re-evaluation to compare old vs. new decisions.`
        );
      } else {
        const res = await api.attachEvidence(caseId, {
          customEvidence: {
            sourceType: customSourceType,
            title: customTitle,
            submittedBy: customSubmitter,
            reliability: customReliability,
            summary: customSummary,
          },
        });
        setCustomTitle('');
        setCustomSummary('');
        setActionNotice(
          `Submitted ${res.attachedEvidence.evidenceId}. Run Re-evaluation to trigger a fresh investigation.`
        );
      }
      await loadDetail(caseId);
      onCaseMutated();
      setEvidenceTab('attached');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to attach evidence.');
    } finally {
      setAttaching(false);
    }
  }

  async function handleReevaluate(evidenceId?: string) {
    setReevaluating(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await api.reevaluateCase(caseId, evidenceId);
      await loadDetail(caseId);
      onCaseMutated();
      if (res.investigation.changeExplanation?.decisionChanged) {
        setActionNotice(
          `Decision revised: ${decisionLabel(
            res.investigation.changeExplanation.previousDecision
          )} -> ${decisionLabel(res.investigation.changeExplanation.newDecision)}. Review comparison below.`
        );
      } else {
        setActionNotice('Fresh re-evaluation completed. Recommendation remained consistent.');
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Re-evaluation failed.');
    } finally {
      setReevaluating(false);
    }
  }

  async function handleApprove(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingApproval(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const payload: {
        reviewerName: string;
        reviewerRole: string;
        notes?: string;
        decision?: DecisionType;
      } = {
        reviewerName,
        reviewerRole,
        notes: approvalNotes || undefined,
      };
      if (overrideDecision !== 'MATCH_AGENT') {
        payload.decision = overrideDecision as DecisionType;
      }
      const res = await api.approveCase(caseId, payload);
      await loadDetail(caseId);
      onCaseMutated();
      setApprovalNotes('');
      setActionNotice(res.notice);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not record human approval.');
    } finally {
      setSubmittingApproval(false);
    }
  }

  async function handleEscalate(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingApproval(true);
    setActionError(null);
    setActionNotice(null);
    try {
      await api.requestReview(caseId, {
        reviewerName: reviewerName || 'Trust Reviewer',
        reviewerRole,
        reason: escalateReason,
      });
      setEscalateReason('');
      setShowEscalateForm(false);
      await loadDetail(caseId);
      onCaseMutated();
      setActionNotice('Case escalated for secondary human review.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Escalation failed.');
    } finally {
      setSubmittingApproval(false);
    }
  }

  function handleCitationClick(sourceType: string, sourceId: string) {
    setHighlightedSourceId(sourceId);
    if (sourceType === 'OFFER') setEvidenceTab('offer');
    else if (sourceType === 'BILL') setEvidenceTab('bill');
    else if (sourceType === 'PAST_CASE') setEvidenceTab('past');
    else if (sourceType === 'NEW_EVIDENCE') setEvidenceTab('attached');
    document.getElementById('case-evidence-sources')?.scrollIntoView({ behavior: 'smooth' });
  }

  if (loading && !detail) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-28 fd-surface rounded-lg" />
        <div className="h-16 fd-surface rounded-lg" />
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-2 h-96 fd-surface rounded-lg" />
          <div className="h-96 fd-surface rounded-lg" />
        </div>
      </div>
    );
  }

  if (loadError || !detail) {
    return (
      <div className="fd-surface border-rose-500/30 rounded-lg p-6 max-w-xl">
        <h2 className="text-base font-semibold text-slate-100">Unable to load case</h2>
        <p className="mt-1 text-sm text-rose-300">{loadError || 'Case not found.'}</p>
        <div className="mt-4 flex gap-3">
          <button
            type="button"
            onClick={() => void loadDetail(caseId)}
            className="px-4 py-2 text-sm font-semibold text-[#052016] bg-emerald-400 rounded-md hover:bg-emerald-300 cursor-pointer"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={onBackToList}
            className="px-4 py-2 text-sm font-medium text-slate-200 bg-slate-800/80 border border-slate-700 rounded-md hover:bg-slate-800 cursor-pointer"
          >
            Back to disputes
          </button>
        </div>
      </div>
    );
  }

  const { disputeCase, offer, bill, pastCases, comparison, availableEvidence } = detail;
  const inv = disputeCase.latestInvestigation;
  const busy = investigating || reevaluating;

  const toolSet = new Set(inv?.toolTraces.map((t) => t.toolName) ?? []);
  const stepDoneMap: Record<string, boolean> = {
    A: Boolean(inv),
    B: Boolean(inv && inv.investigationPlan.length > 0),
    C: toolSet.has('getOfferTerms'),
    D: toolSet.has('getBillEvidence'),
    E: toolSet.has('searchPastCases'),
    F: Boolean(inv && inv.checks.length > 0),
    G: Boolean(inv?.decision),
    H: Boolean(inv),
    I: disputeCase.status === 'RESOLVED',
    J: disputeCase.investigationHistory.length > 1,
  };

  const suggestedForCase = availableEvidence.filter(
    (ev) => ev.suggestedCaseId === disputeCase.caseId || ev.merchantId === disputeCase.merchantId
  );

  // Evidence comparison buckets grounded strictly in real backend output
  const supportingRules = inv?.deterministicValidation?.rules.filter((r) => r.status === 'PASS') ?? [];
  const supportingChecks = inv?.checks.filter((c) => c.status === 'PASS') ?? [];
  const conflicts = inv?.conflictingRecords ?? comparison.consistencyCheck.conflicts ?? [];
  const missingItems = inv?.missingEvidence ?? comparison.consistencyCheck.missingEvidence ?? [];
  const prevHistory =
    disputeCase.investigationHistory.length > 1
      ? disputeCase.investigationHistory[disputeCase.investigationHistory.length - 2]
      : null;

  return (
    <div className="space-y-6 fd-animate-rise">
      {/* Top case selector & actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBackToList}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-900/70 border border-slate-700/80 rounded-md hover:bg-slate-800 hover:border-slate-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Disputes</span>
          </button>

          <select
            aria-label="Switch dispute case"
            value={disputeCase.caseId}
            onChange={(e) => onSelectCase(e.target.value)}
            className="h-9 px-3 text-xs font-mono bg-slate-900/80 border border-slate-700/80 rounded-md text-slate-100 max-w-[290px] truncate focus:outline-none focus:border-emerald-500/70 focus:ring-2 focus:ring-emerald-500/20"
          >
            {allCaseIds.map((c) => (
              <option key={c.caseId} value={c.caseId}>
                {c.caseId} — {c.merchantName}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleInvestigate()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-[#052016] bg-emerald-400 rounded-md hover:bg-emerald-300 disabled:opacity-55 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
          >
            {investigating ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {investigating
                ? 'Running agent...'
                : inv
                  ? 'Re-run investigation'
                  : 'Run AI investigation'}
            </span>
          </button>

          {inv && disputeCase.attachedEvidence.length > 0 ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleReevaluate()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-md hover:bg-emerald-500/20 disabled:opacity-55 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            >
              {reevaluating ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{reevaluating ? 'Re-evaluating...' : 'Re-evaluate with new evidence'}</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Feedback alerts */}
      {actionError ? (
        <div
          role="alert"
          className="bg-rose-500/10 border border-rose-500/30 rounded-md px-4 py-3 text-sm text-rose-200 flex items-start gap-2.5"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-400" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      ) : null}

      {actionNotice ? (
        <div
          role="status"
          className="bg-emerald-500/10 border border-emerald-500/30 rounded-md px-4 py-3 text-sm text-emerald-200 flex items-start gap-2.5"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-400" aria-hidden="true" />
          <span>{actionNotice}</span>
        </div>
      ) : null}

      {/* Case Summary Header */}
      <section className="fd-surface rounded-lg p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400 font-mono tabular-nums">
              <span className="font-semibold text-emerald-400">{disputeCase.caseId}</span>
              <span aria-hidden="true">·</span>
              <span>{issueTypeLabel(disputeCase.issueType)}</span>
              <span aria-hidden="true">·</span>
              <span>{priorityLabel(disputeCase.priority)} priority</span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-300">{statusLabel(disputeCase.status)}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-50">
              {disputeCase.title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-400">
              <span>
                Customer:{' '}
                <strong className="font-medium text-slate-100">{disputeCase.customerName}</strong>
              </span>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span>
                Merchant:{' '}
                <strong className="font-medium text-slate-100">{disputeCase.merchantName}</strong>
              </span>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span className="font-mono text-xs text-slate-300 tabular-nums">
                {disputeCase.offerId} / {disputeCase.billId}
              </span>
            </div>
          </div>

          <div className="flex flex-row lg:flex-col items-baseline lg:items-end justify-between gap-2 shrink-0 border-t lg:border-t-0 pt-3 lg:pt-0 border-slate-800/80">
            <div className="font-mono text-2xl font-semibold text-slate-50 tabular-nums">
              {formatCurrency(disputeCase.customerClaimAmount, disputeCase.currency)}
            </div>
            <DecisionText decision={disputeCase.currentDecision} />
          </div>
        </div>

        {/* Customer complaint & Merchant statement */}
        <div className="mt-5 pt-5 border-t border-slate-800/80 grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-400">Customer complaint</div>
            <p className="text-sm text-slate-200 leading-relaxed">{disputeCase.customerComplaint}</p>
          </div>
          <div className="space-y-1.5 md:border-l md:border-slate-800/80 md:pl-6">
            <div className="text-xs font-medium text-slate-400">Merchant statement</div>
            <p className="text-sm text-slate-200 leading-relaxed">{disputeCase.merchantStatement}</p>
          </div>
        </div>
      </section>

      {/* Investigation Workflow Timeline (Steps A–J) */}
      <section
        aria-label="Investigation progress timeline"
        className="fd-surface rounded-lg px-5 py-4 overflow-x-auto"
      >
        <div className="flex items-center justify-between gap-4 mb-3">
          <h2 className="text-xs font-semibold text-slate-300">
            Investigation workflow (Steps A–J)
          </h2>
          {inv ? (
            <span className="font-mono text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
              Run v{inv.version} · {inv.stepAuditTrail?.length ?? inv.toolTraces.length} tool steps ·{' '}
              {formatDateTime(inv.executedAt)}
            </span>
          ) : (
            <span className="text-xs text-slate-400">Not yet executed</span>
          )}
        </div>
        <div className="flex items-center justify-between min-w-[780px] gap-2">
          {WORKFLOW_STEPS.map((step, idx) => {
            const done = stepDoneMap[step.id];
            const active = busy && !done && idx <= 6;
            return (
              <div key={step.id} className="flex-1 flex items-center gap-2 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`inline-flex h-5 w-5 items-center justify-center rounded-sm font-mono text-[11px] font-semibold shrink-0 transition-colors ${
                      done
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : active
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                          : 'bg-slate-800/80 text-slate-500 border border-slate-700/60'
                    }`}
                  >
                    {step.id}
                  </span>
                  <span
                    className={`text-xs whitespace-nowrap ${
                      done
                        ? 'font-medium text-slate-100'
                        : active
                          ? 'font-medium text-sky-300'
                          : 'text-slate-500'
                    }`}
                  >
                    {step.label}
                  </span>
                </div>
                {idx < WORKFLOW_STEPS.length - 1 ? (
                  <div
                    className={`h-px flex-1 transition-colors ${
                      done ? 'bg-emerald-500/45' : 'bg-slate-800'
                    }`}
                    aria-hidden="true"
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      {/* Main Workspace Columns */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        {/* Left/main column (2 cols) */}
        <div className="xl:col-span-2 space-y-6">
          {/* Re-evaluation Animated Timeline & Diff */}
          {inv?.changeExplanation ? (
            <section className="fd-surface border-emerald-500/30 rounded-lg p-5 sm:p-6 space-y-5 fd-animate-rise">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GitCompareArrows className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <h2 className="text-base font-semibold text-slate-50">
                    Re-evaluation decision timeline
                  </h2>
                </div>
                <span className="font-mono text-xs text-emerald-300 tabular-nums">
                  {inv.changeExplanation.decisionChanged ? 'Decision revised' : 'Decision reaffirmed'} ·
                  v{disputeCase.investigationHistory.length}
                </span>
              </div>

              {/* Before vs After Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center border-y border-slate-800/80 py-4 bg-slate-950/35 -mx-5 sm:-mx-6 px-5 sm:px-6">
                <div>
                  <div className="text-[11px] font-medium text-slate-400 mb-1">Previous decision</div>
                  <DecisionText decision={inv.changeExplanation.previousDecision} />
                  <div className="font-mono text-xs text-slate-400 mt-1 tabular-nums">
                    {inv.changeExplanation.previousConfidence}% confidence
                    {prevHistory ? ` · v${prevHistory.version}` : ''}
                  </div>
                </div>

                <div className="flex items-center justify-start sm:justify-center text-emerald-400/80">
                  <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </div>

                <div>
                  <div className="text-[11px] font-medium text-slate-400 mb-1">Updated decision</div>
                  <DecisionText decision={inv.changeExplanation.newDecision} />
                  <div className="font-mono text-xs text-slate-200 mt-1 tabular-nums">
                    {inv.changeExplanation.newConfidence}% confidence (
                    {inv.changeExplanation.newConfidence - inv.changeExplanation.previousConfidence >= 0
                      ? '+'
                      : ''}
                    {inv.changeExplanation.newConfidence - inv.changeExplanation.previousConfidence}%)
                  </div>
                </div>
              </div>

              {/* Animated vertical revision timeline */}
              <ol className="relative space-y-4 pl-6 border-l border-slate-700/80">
                <li
                  className="relative fd-animate-rise"
                  style={{ animationDelay: '0ms' }}
                >
                  <span
                    className="absolute -left-[29px] top-1 h-2.5 w-2.5 rounded-full bg-slate-500 ring-4 ring-[#0c1426]"
                    aria-hidden="true"
                  />
                  <div className="text-xs font-medium text-slate-200">
                    Initial recommendation:{' '}
                    <span className="text-slate-100">
                      {decisionLabel(inv.changeExplanation.previousDecision)}
                    </span>{' '}
                    <span className="font-mono text-slate-400 tabular-nums">
                      ({inv.changeExplanation.previousConfidence}%)
                    </span>
                  </div>
                  {prevHistory ? (
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5 tabular-nums">
                      {formatDateTime(prevHistory.executedAt)} · {prevHistory.runId}
                    </div>
                  ) : null}
                </li>

                <li
                  className="relative fd-animate-rise"
                  style={{ animationDelay: '60ms' }}
                >
                  <span
                    className="absolute -left-[29px] top-1 h-2.5 w-2.5 rounded-full bg-amber-400 ring-4 ring-[#0c1426]"
                    aria-hidden="true"
                  />
                  <div className="text-xs font-medium text-amber-200">
                    New evidence arrived: {inv.changeExplanation.evidenceAddedTitle}
                  </div>
                  {disputeCase.attachedEvidence.length > 0 ? (
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                      Trigger record:{' '}
                      {disputeCase.attachedEvidence[disputeCase.attachedEvidence.length - 1].evidenceId}
                    </div>
                  ) : null}
                </li>

                <li
                  className="relative fd-animate-rise"
                  style={{ animationDelay: '120ms' }}
                >
                  <span
                    className="absolute -left-[29px] top-1 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-4 ring-[#0c1426]"
                    aria-hidden="true"
                  />
                  <div className="text-xs font-medium text-emerald-300">
                    Fresh investigation completed:{' '}
                    {decisionLabel(inv.changeExplanation.newDecision)}{' '}
                    <span className="font-mono tabular-nums">
                      ({inv.changeExplanation.newConfidence}%)
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed mt-1">
                    {inv.changeExplanation.whatChanged}
                  </p>
                </li>
              </ol>

              {(inv.changeExplanation.resolvedConflicts.length > 0 ||
                inv.changeExplanation.newlyDetectedIssues.length > 0 ||
                inv.changeExplanation.updatedFactors.length > 0) ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-800/80">
                  {inv.changeExplanation.resolvedConflicts.length > 0 ? (
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-emerald-400">
                        Resolved conflicts
                      </div>
                      <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                        {inv.changeExplanation.resolvedConflicts.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {inv.changeExplanation.newlyDetectedIssues.length > 0 ? (
                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-amber-300">
                        Newly detected issues
                      </div>
                      <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                        {inv.changeExplanation.newlyDetectedIssues.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {inv.changeExplanation.updatedFactors.length > 0 ? (
                    <div className="md:col-span-2 space-y-1.5">
                      <div className="text-xs font-semibold text-slate-300">Updated factors</div>
                      <ul className="space-y-1 text-xs text-slate-400 list-disc pl-4">
                        {inv.changeExplanation.updatedFactors.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {inv.changeExplanation.ruleDeltas && inv.changeExplanation.ruleDeltas.length > 0 ? (
                <div className="pt-3 border-t border-slate-800/80 space-y-2.5">
                  <div className="text-xs font-semibold text-slate-300">
                    Rule status changes ({inv.changeExplanation.ruleDeltas.length})
                  </div>
                  <div className="overflow-x-auto rounded-md border border-slate-800/80">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-slate-900/70 border-b border-slate-800/80 text-slate-400">
                        <tr>
                          <th className="py-2.5 px-3 font-medium">Business rule</th>
                          <th className="py-2.5 px-3 font-medium">Before</th>
                          <th className="py-2.5 px-3 font-medium">After</th>
                          <th className="py-2.5 px-3 font-medium">Detail</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {inv.changeExplanation.ruleDeltas.map((delta) => (
                          <tr key={delta.rule} className="hover:bg-slate-800/25">
                            <td className="py-2.5 px-3 font-medium text-slate-100 whitespace-nowrap">
                              {delta.label}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <CheckStatusText status={delta.previousStatus} />
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <CheckStatusText status={delta.newStatus} />
                            </td>
                            <td className="py-2.5 px-3 text-slate-300">{delta.note}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          {/* Evidence Comparison: Supporting / Conflicting / Missing */}
          {inv ? (
            <section className="fd-surface rounded-lg p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800/80 pb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-50">Evidence comparison</h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Structured separation of corroborating records, contradictions, and evidence gaps.
                  </p>
                </div>
                <div className="font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                  {supportingRules.length || supportingChecks.length} supporting · {conflicts.length}{' '}
                  conflicts · {missingItems.length} missing
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {/* Supporting Evidence */}
                <div className="space-y-2.5 rounded-md bg-emerald-500/[0.05] border border-emerald-500/20 p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>
                      Supporting ({supportingRules.length || supportingChecks.length})
                    </span>
                  </div>
                  {(supportingRules.length > 0 ? supportingRules : supportingChecks).length === 0 ? (
                    <p className="text-xs text-slate-400">
                      No rules currently pass without conflict or missing data.
                    </p>
                  ) : (
                    <ul className="space-y-2 text-xs text-slate-200">
                      {supportingRules.length > 0
                        ? supportingRules.map((r) => (
                            <li key={r.rule} className="leading-snug">
                              <div className="font-medium text-slate-100">{r.label}</div>
                              <div className="text-slate-400 mt-0.5">{r.actual}</div>
                            </li>
                          ))
                        : supportingChecks.map((c) => (
                            <li key={c.key} className="leading-snug">
                              <div className="font-medium text-slate-100">{c.label}</div>
                              <div className="text-slate-400 mt-0.5">{c.finding}</div>
                            </li>
                          ))}
                    </ul>
                  )}
                </div>

                {/* Conflicting Evidence */}
                <div className="space-y-2.5 rounded-md bg-rose-500/[0.05] border border-rose-500/20 p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-rose-300">
                    <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" aria-hidden="true" />
                    <span>Conflicting ({conflicts.length})</span>
                  </div>
                  {conflicts.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      No contradictions detected across linked offer, bill, and settlement records.
                    </p>
                  ) : (
                    <ul className="space-y-2.5 text-xs">
                      {conflicts.map((conf) => (
                        <li key={conf.id} className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-100">{conf.field}</span>
                            <span className="font-mono text-[10px] text-rose-300 uppercase">
                              {conf.severity}
                            </span>
                          </div>
                          <div className="text-slate-400 font-mono text-[11px] leading-snug">
                            <span className="text-slate-300">{conf.sourceA}:</span> {conf.valueA}
                          </div>
                          <div className="text-slate-400 font-mono text-[11px] leading-snug">
                            <span className="text-rose-200">{conf.sourceB}:</span> {conf.valueB}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Missing Evidence */}
                <div className="space-y-2.5 rounded-md bg-amber-500/[0.05] border border-amber-500/20 p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
                    <HelpCircle className="h-4 w-4 text-amber-300 shrink-0" aria-hidden="true" />
                    <span>Missing ({missingItems.length})</span>
                  </div>
                  {missingItems.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      All required core evidence fields are present in the investigation record.
                    </p>
                  ) : (
                    <ul className="space-y-2 text-xs text-slate-200 list-disc pl-4 leading-snug">
                      {missingItems.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {/* Detailed conflict table when contradictions exist */}
              {conflicts.length > 0 ? (
                <div className="pt-2 space-y-2">
                  <div className="text-xs font-semibold text-rose-300">
                    Conflict details ({conflicts.length})
                  </div>
                  <div className="overflow-x-auto rounded-md border border-rose-500/25">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-rose-950/35 border-b border-rose-500/25 text-rose-200">
                        <tr>
                          <th className="py-2.5 px-3 font-medium">Field & explanation</th>
                          <th className="py-2.5 px-3 font-medium">Source A</th>
                          <th className="py-2.5 px-3 font-medium">Source B</th>
                          <th className="py-2.5 px-3 font-medium">Severity</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-rose-500/15">
                        {conflicts.map((conf) => (
                          <tr key={conf.id}>
                            <td className="py-2.5 px-3 align-top">
                              <div className="font-medium text-slate-100">{conf.field}</div>
                              <div className="text-slate-400 mt-0.5 leading-relaxed">
                                {conf.explanation}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 align-top">
                              <div className="font-mono text-slate-400">{conf.sourceA}</div>
                              <div className="text-slate-200 mt-0.5">{conf.valueA}</div>
                            </td>
                            <td className="py-2.5 px-3 align-top">
                              <div className="font-mono text-rose-300">{conf.sourceB}</div>
                              <div className="text-slate-100 mt-0.5">{conf.valueB}</div>
                            </td>
                            <td className="py-2.5 px-3 align-top font-mono font-semibold text-rose-300 whitespace-nowrap">
                              {conf.severity}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          {/* AI Agent Panel: Reasoning + Tool Execution Trace */}
          {inv ? (
            <section className="fd-surface rounded-lg p-5 sm:p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800/80 pb-4">
                <div className="flex items-center gap-2.5">
                  <Bot className="h-4.5 w-4.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  <div>
                    <h2 className="text-base font-semibold text-slate-50">
                      AI agent investigation trace
                    </h2>
                    <p className="text-xs text-slate-400 font-mono mt-0.5">
                      {inv.runId} · Model {inv.model}
                    </p>
                  </div>
                </div>
                {inv.structuredDecision ? (
                  <button
                    type="button"
                    onClick={() => setShowStructuredJson((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{showStructuredJson ? 'Hide decision JSON' : 'Decision JSON'}</span>
                  </button>
                ) : null}
              </div>

              {showStructuredJson && inv.structuredDecision ? (
                <pre className="text-[11px] font-mono bg-[#050914] border border-slate-800 text-emerald-200 rounded-md p-4 overflow-x-auto max-h-72">
                  {JSON.stringify(inv.structuredDecision, null, 2)}
                </pre>
              ) : null}

              {/* Reasoning summary */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-400">Agent explanation</div>
                <p className="text-sm text-slate-100 leading-relaxed">{inv.reasoningSummary}</p>
              </div>

              {/* Step-by-step tool calls */}
              <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
                <div className="text-xs font-semibold text-slate-400">
                  Actual tool call sequence ({inv.stepAuditTrail?.length ?? inv.toolTraces.length} steps)
                </div>

                {inv.stepAuditTrail && inv.stepAuditTrail.length > 0 ? (
                  <div className="rounded-md border border-slate-800/80 divide-y divide-slate-800/70">
                    {inv.stepAuditTrail.map((step) => {
                      const isExpanded = expandedAuditStep === step.stepNumber;
                      return (
                        <div key={step.stepNumber} className="text-xs">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedAuditStep(isExpanded ? null : step.stepNumber)
                            }
                            className="w-full px-3.5 py-3 text-left flex items-start justify-between gap-3 hover:bg-slate-800/35 transition-colors cursor-pointer"
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5 text-emerald-400 mt-0.5 shrink-0" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 text-slate-500 mt-0.5 shrink-0" />
                              )}
                              <div className="min-w-0">
                                <div className="font-mono text-slate-100">
                                  <span className="text-emerald-400 font-semibold">
                                    Step {step.stepNumber}
                                  </span>{' '}
                                  · {step.toolName}()
                                </div>
                                <div className="text-slate-400 mt-0.5 leading-snug">
                                  {step.reasonForNextStep}
                                </div>
                              </div>
                            </div>
                            <span className="font-mono text-[11px] text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
                              {formatDateTime(step.timestamp)}
                            </span>
                          </button>
                          {isExpanded ? (
                            <div className="px-9 pb-3.5 grid grid-cols-1 md:grid-cols-2 gap-3">
                              <div>
                                <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                                  Validated input
                                </div>
                                <pre className="text-[11px] font-mono bg-[#050914] border border-slate-800 text-slate-200 rounded p-2.5 overflow-x-auto max-h-48">
                                  {JSON.stringify(step.input, null, 2)}
                                </pre>
                              </div>
                              <div>
                                <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
                                  Validated result
                                </div>
                                <pre className="text-[11px] font-mono bg-[#050914] border border-slate-800 text-emerald-200 rounded p-2.5 overflow-x-auto max-h-48">
                                  {JSON.stringify(step.result, null, 2)}
                                </pre>
                              </div>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-800/70">
                    {inv.toolTraces.map((trace) => (
                      <div
                        key={trace.id}
                        className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-emerald-400">
                            {trace.toolName}()
                          </span>
                          <span className="text-slate-300 ml-2">{trace.resultSummary}</span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
                          {trace.durationMs}ms
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Step-by-step reasoning */}
              <div className="space-y-2 pt-2 border-t border-slate-800/80">
                <div className="text-xs font-semibold text-slate-400">Step-by-step reasoning</div>
                <ol className="space-y-2 text-sm text-slate-200 list-decimal pl-5 leading-relaxed">
                  {inv.stepByStepReasoning.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>

              {/* Deterministic 9-Rule Matrix */}
              {inv.deterministicValidation ? (
                <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-400">
                      Deterministic TypeScript rules ({inv.deterministicValidation.rules.length})
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAllRules((prev) => !prev)}
                      className="text-xs font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
                    >
                      {showAllRules ? 'Collapse table' : 'Expand table'}
                    </button>
                  </div>
                  {showAllRules ? (
                    <div className="overflow-x-auto rounded-md border border-slate-800/80">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-slate-900/70 border-b border-slate-800/80 text-slate-400">
                          <tr>
                            <th className="py-2.5 px-3 font-medium">Rule</th>
                            <th className="py-2.5 px-3 font-medium">Expected</th>
                            <th className="py-2.5 px-3 font-medium">Actual</th>
                            <th className="py-2.5 px-3 font-medium">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60">
                          {inv.deterministicValidation.rules.map((r) => (
                            <tr key={r.rule} className="hover:bg-slate-800/20">
                              <td className="py-2.5 px-3 align-top">
                                <div className="font-medium text-slate-100">{r.label}</div>
                                <div className="text-[11px] text-slate-400 mt-0.5">{r.detail}</div>
                              </td>
                              <td className="py-2.5 px-3 align-top text-slate-300">{r.expected}</td>
                              <td className="py-2.5 px-3 align-top font-mono text-[11px] text-slate-200">
                                {r.actual}
                              </td>
                              <td className="py-2.5 px-3 align-top whitespace-nowrap">
                                <CheckStatusText status={r.status} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Citations */}
              <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
                <div className="text-xs font-semibold text-slate-400">
                  Verified evidence citations ({inv.citations.length})
                </div>
                <div className="divide-y divide-slate-800/60">
                  {inv.citations.map((cit, idx) => (
                    <div
                      key={idx}
                      className="py-2.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => handleCitationClick(cit.sourceType, cit.sourceId)}
                          className="font-mono font-medium text-emerald-400 hover:text-emerald-300 hover:underline cursor-pointer"
                        >
                          {cit.sourceId} · {cit.field}
                        </button>
                        <p className="text-slate-200">&ldquo;{cit.excerpt}&rdquo;</p>
                        <p className="text-slate-400">{cit.relevance}</p>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 shrink-0">
                        {cit.sourceType}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          ) : (
            /* Uninvestigated state — real deterministic baseline check + trigger button */
            <section className="fd-surface rounded-lg p-6 sm:p-8 space-y-5">
              <div className="space-y-1.5">
                <h2 className="text-lg font-semibold text-slate-50">
                  Ready for multi-source investigation
                </h2>
                <p className="text-sm text-slate-400 max-w-2xl leading-relaxed">
                  FairDeal AI will independently query offer terms (
                  <span className="font-mono text-emerald-300">{disputeCase.offerId}</span>), POS
                  bill records (
                  <span className="font-mono text-emerald-300">{disputeCase.billId}</span>),
                  historical precedents, and attached evidence to generate a cited recommendation
                  for human approval.
                </p>
              </div>

              <div className="border-t border-slate-800/80 pt-4 space-y-2.5">
                <div className="text-xs font-semibold text-slate-400">
                  Pre-flight deterministic source check ({comparison.totalRecords} sources linked)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs">
                  <div className="flex items-center justify-between py-2.5 border-b border-slate-800/60">
                    <span className="text-slate-300">Minimum spend</span>
                    <CheckStatusText status={comparison.minimumSpendCheck.status} />
                  </div>
                  <div className="flex items-center justify-between py-2.5 border-b border-slate-800/60">
                    <span className="text-slate-300">Expiry & blackout</span>
                    <CheckStatusText status={comparison.expiryCheck.status} />
                  </div>
                  <div className="flex items-center justify-between py-2.5 border-b border-slate-800/60">
                    <span className="text-slate-300">Valid days & hours</span>
                    <CheckStatusText status={comparison.validDaysAndHoursCheck.status} />
                  </div>
                  <div className="flex items-center justify-between py-2.5 border-b border-slate-800/60">
                    <span className="text-slate-300">Exclusions & stacking</span>
                    <CheckStatusText status={comparison.exclusionsCheck.status} />
                  </div>
                </div>
              </div>

              <div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleInvestigate()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#052016] bg-emerald-400 rounded-md hover:bg-emerald-300 disabled:opacity-55 transition-colors cursor-pointer"
                >
                  {investigating ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Play className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{investigating ? 'Running investigation...' : 'Run AI investigation'}</span>
                </button>
              </div>
            </section>
          )}
        </div>

        {/* Right rail: Decision Panel, New Evidence, Human Approval */}
        <div className="space-y-6">
          {/* Decision Panel */}
          <section className="fd-surface rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Decision summary</h2>
              <DecisionText decision={disputeCase.currentDecision} />
            </div>

            <ConfidenceBar
              confidence={disputeCase.currentConfidence}
              decision={disputeCase.currentDecision}
              rationale={
                inv?.confidenceRationale ??
                'Run the investigation agent to compute evidence-grounded confidence.'
              }
            />

            {inv?.recommendedAction ? (
              <div className="pt-3 border-t border-slate-800/80 space-y-1">
                <div className="text-xs font-medium text-slate-400">Recommended next step</div>
                <p className="text-xs text-slate-200 leading-relaxed">{inv.recommendedAction}</p>
              </div>
            ) : null}

            {inv && inv.citations.length > 0 ? (
              <div className="pt-3 border-t border-slate-800/80 space-y-1.5">
                <div className="text-xs font-medium text-slate-400">Referenced records</div>
                <div className="flex flex-wrap gap-x-2.5 gap-y-1 font-mono text-[11px]">
                  {Array.from(new Set(inv.citations.map((c) => c.sourceId))).map((srcId) => {
                    const cit = inv.citations.find((c) => c.sourceId === srcId)!;
                    return (
                      <button
                        key={srcId}
                        type="button"
                        onClick={() => handleCitationClick(cit.sourceType, cit.sourceId)}
                        className="text-emerald-400 hover:text-emerald-300 hover:underline cursor-pointer"
                      >
                        {srcId}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </section>

          {/* Attach Supplemental Evidence */}
          <section className="fd-surface rounded-lg p-5 space-y-4">
            <div className="flex items-center gap-2">
              <FilePlus2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-100">
                Attach supplemental evidence
              </h2>
            </div>

            <div className="flex gap-1 p-1 bg-slate-950/70 border border-slate-800/80 rounded-md">
              <button
                type="button"
                onClick={() => setEvidenceMode('preset')}
                className={`flex-1 py-1.5 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
                  evidenceMode === 'preset'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'text-slate-400 border border-transparent hover:text-slate-200'
                }`}
              >
                Available records
              </button>
              <button
                type="button"
                onClick={() => setEvidenceMode('custom')}
                className={`flex-1 py-1.5 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
                  evidenceMode === 'custom'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'text-slate-400 border border-transparent hover:text-slate-200'
                }`}
              >
                Add custom
              </button>
            </div>

            <form onSubmit={handleAttachEvidence} className="space-y-3">
              {evidenceMode === 'preset' ? (
                availableEvidence.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    All catalog evidence items are already attached to this case.
                  </p>
                ) : (
                  <div className="space-y-2">
                    <label
                      htmlFor="preset-evidence"
                      className="block text-xs font-medium text-slate-300"
                    >
                      Choose evidence from dataset
                    </label>
                    <select
                      id="preset-evidence"
                      value={selectedPresetId}
                      onChange={(e) => setSelectedPresetId(e.target.value)}
                      className={DARK_SELECT_CLASS}
                    >
                      {suggestedForCase.length > 0 ? (
                        <optgroup label="Recommended for this case">
                          {suggestedForCase.map((ev) => (
                            <option key={ev.evidenceId} value={ev.evidenceId}>
                              {ev.evidenceId} — {ev.title}
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                      <optgroup label="Other available records">
                        {availableEvidence
                          .filter(
                            (ev) => !suggestedForCase.some((s) => s.evidenceId === ev.evidenceId)
                          )
                          .map((ev) => (
                            <option key={ev.evidenceId} value={ev.evidenceId}>
                              {ev.evidenceId} — {ev.title}
                            </option>
                          ))}
                      </optgroup>
                    </select>
                    {selectedPresetId ? (
                      <p className="text-xs text-slate-400 leading-relaxed">
                        {availableEvidence.find((e) => e.evidenceId === selectedPresetId)?.summary}
                      </p>
                    ) : null}
                  </div>
                )
              ) : (
                <div className="space-y-2.5">
                  <input
                    type="text"
                    required
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    placeholder="Evidence title (e.g. Updated POS slip)"
                    className={DARK_INPUT_CLASS}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label="Evidence source type"
                      value={customSourceType}
                      onChange={(e) =>
                        setCustomSourceType(e.target.value as NewEvidenceItem['sourceType'])
                      }
                      className={DARK_SELECT_CLASS}
                    >
                      <option value="POS_SETTLEMENT">POS settlement</option>
                      <option value="MERCHANT_MEMO">Merchant memo</option>
                      <option value="ITEMIZED_RECEIPT">Itemized receipt</option>
                      <option value="BANK_SETTLEMENT">Bank settlement</option>
                      <option value="POS_VOID_SLIP">POS void slip</option>
                      <option value="KITCHEN_LOG">Kitchen log</option>
                      <option value="TABLE_RESERVATION">Table log</option>
                      <option value="APP_TELEMETRY">App telemetry</option>
                      <option value="CUSTOMER_STATEMENT">Customer statement</option>
                    </select>
                    <select
                      aria-label="Submitted by"
                      value={customSubmitter}
                      onChange={(e) =>
                        setCustomSubmitter(e.target.value as NewEvidenceItem['submittedBy'])
                      }
                      className={DARK_SELECT_CLASS}
                    >
                      <option value="Merchant">Merchant</option>
                      <option value="Customer">Customer</option>
                      <option value="Payment Processor">Payment Processor</option>
                      <option value="Operations">Operations</option>
                    </select>
                  </div>
                  <select
                    aria-label="Evidence reliability"
                    value={customReliability}
                    onChange={(e) =>
                      setCustomReliability(e.target.value as NewEvidenceItem['reliability'])
                    }
                    className={DARK_SELECT_CLASS}
                  >
                    <option value="HIGH">High reliability</option>
                    <option value="MEDIUM">Medium reliability</option>
                    <option value="LOW">Low reliability</option>
                  </select>
                  <textarea
                    required
                    rows={3}
                    value={customSummary}
                    onChange={(e) => setCustomSummary(e.target.value)}
                    placeholder="Summarize what this record verifies or contradicts..."
                    className={DARK_TEXTAREA_CLASS}
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={
                  attaching || (evidenceMode === 'preset' && availableEvidence.length === 0)
                }
                className="w-full py-2 px-3 text-xs font-medium text-slate-100 bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700 rounded-md transition-colors disabled:opacity-50 cursor-pointer"
              >
                {attaching ? 'Attaching...' : 'Attach evidence to case'}
              </button>
            </form>

            {disputeCase.attachedEvidence.length > 0 ? (
              <div className="pt-3 border-t border-slate-800/80 space-y-2">
                <div className="text-[11px] font-medium text-slate-400">
                  Attached ({disputeCase.attachedEvidence.length})
                </div>
                {disputeCase.attachedEvidence.map((ev) => (
                  <div
                    key={ev.evidenceId}
                    className="text-xs text-slate-300 flex items-center justify-between gap-2"
                  >
                    <span className="truncate font-mono text-slate-200">{ev.evidenceId}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleReevaluate(ev.evidenceId)}
                      className="text-emerald-400 hover:text-emerald-300 font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      Re-evaluate
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </section>

          {/* Human Approval Controls */}
          <section className="fd-surface rounded-lg p-5 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-100">Human approval</h2>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              Explicit human sign-off records a final trust decision only. No money is transferred
              and no automated messages are sent.
            </p>

            {!showEscalateForm ? (
              <form onSubmit={handleApprove} className="space-y-3">
                <div>
                  <label
                    htmlFor="reviewer-name"
                    className="block text-xs font-medium text-slate-300 mb-1"
                  >
                    Reviewer name
                  </label>
                  <input
                    id="reviewer-name"
                    type="text"
                    required
                    value={reviewerName}
                    onChange={(e) => setReviewerName(e.target.value)}
                    placeholder="e.g. Tariq Mehmood"
                    className={DARK_INPUT_CLASS}
                  />
                </div>

                <div>
                  <label
                    htmlFor="reviewer-role"
                    className="block text-xs font-medium text-slate-300 mb-1"
                  >
                    Role
                  </label>
                  <select
                    id="reviewer-role"
                    value={reviewerRole}
                    onChange={(e) => setReviewerRole(e.target.value)}
                    className={DARK_SELECT_CLASS}
                  >
                    <option value="Trust Analyst">Trust Analyst</option>
                    <option value="Senior Trust Analyst">Senior Trust Analyst</option>
                    <option value="Dispute Operations Lead">Dispute Operations Lead</option>
                    <option value="Trust Policy Manager">Trust Policy Manager</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="override-select"
                    className="block text-xs font-medium text-slate-300 mb-1"
                  >
                    Decision to record
                  </label>
                  <select
                    id="override-select"
                    value={overrideDecision}
                    onChange={(e) => setOverrideDecision(e.target.value)}
                    className={DARK_SELECT_CLASS}
                  >
                    {disputeCase.currentDecision ? (
                      <option value="MATCH_AGENT">
                        Approve recommendation ({decisionLabel(disputeCase.currentDecision)})
                      </option>
                    ) : null}
                    <option value="ELIGIBLE">Override: Eligible</option>
                    <option value="NOT_ELIGIBLE">Override: Not eligible</option>
                    <option value="NEEDS_HUMAN_REVIEW">Override: Needs human review</option>
                    <option value="INSUFFICIENT_EVIDENCE">Override: Insufficient evidence</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="approval-notes"
                    className="block text-xs font-medium text-slate-300 mb-1"
                  >
                    Reviewer note{' '}
                    {overrideDecision !== 'MATCH_AGENT' ? '(required for override)' : '(optional)'}
                  </label>
                  <textarea
                    id="approval-notes"
                    rows={2}
                    required={overrideDecision !== 'MATCH_AGENT'}
                    value={approvalNotes}
                    onChange={(e) => setApprovalNotes(e.target.value)}
                    placeholder="Document rationale for the audit log..."
                    className={DARK_TEXTAREA_CLASS}
                  />
                </div>

                <div className="space-y-2 pt-1">
                  <button
                    type="submit"
                    disabled={submittingApproval}
                    className="w-full py-2.5 px-4 text-sm font-semibold text-[#052016] bg-emerald-400 hover:bg-emerald-300 rounded-md transition-colors disabled:opacity-55 cursor-pointer"
                  >
                    {submittingApproval ? 'Recording...' : 'Approve & record decision'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowEscalateForm(true)}
                    className="w-full py-2 px-4 text-xs font-medium text-amber-200 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 rounded-md transition-colors cursor-pointer"
                  >
                    Request secondary human review
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleEscalate} className="space-y-3">
                <input
                  type="text"
                  value={reviewerName}
                  onChange={(e) => setReviewerName(e.target.value)}
                  placeholder="Your name"
                  className={DARK_INPUT_CLASS}
                />
                <textarea
                  required
                  rows={3}
                  value={escalateReason}
                  onChange={(e) => setEscalateReason(e.target.value)}
                  placeholder="Why does this case need secondary human review?"
                  className={DARK_TEXTAREA_CLASS}
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={submittingApproval}
                    className="flex-1 py-2 text-xs font-semibold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-md cursor-pointer"
                  >
                    Escalate case
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowEscalateForm(false)}
                    className="px-3 py-2 text-xs font-medium text-slate-300 bg-slate-800 border border-slate-700 rounded-md hover:bg-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {disputeCase.humanActions.length > 0 ? (
              <div className="pt-3 border-t border-slate-800/80 space-y-2.5">
                <div className="text-[11px] font-medium text-slate-400">Human decision log</div>
                {disputeCase.humanActions.map((act) => (
                  <div key={act.actionId} className="text-xs text-slate-300 space-y-0.5">
                    <div className="font-medium text-slate-100">
                      {act.reviewerName} · {act.type.replace('_', ' ')} (
                      {decisionLabel(act.decisionRecorded)})
                    </div>
                    <div className="text-slate-400">{act.notes}</div>
                    <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {formatDateTime(act.timestamp)}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </section>
        </div>
      </div>

      {/* Case Evidence Sources Panel */}
      <section id="case-evidence-sources" className="fd-surface rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-100">Source evidence records</h2>
          <div className="flex flex-wrap gap-1 p-1 bg-slate-950/70 border border-slate-800/80 rounded-md">
            {(
              [
                { id: 'offer', label: 'Offer terms' },
                { id: 'bill', label: 'Bill & POS' },
                { id: 'past', label: `Past cases (${pastCases.length})` },
                { id: 'attached', label: `New evidence (${disputeCase.attachedEvidence.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setEvidenceTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  evidenceTab === tab.id
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'text-slate-400 border border-transparent hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5">
          {evidenceTab === 'offer' && offer ? (
            <div
              className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4 text-sm ${
                highlightedSourceId === offer.offerId
                  ? 'bg-emerald-500/[0.06] -m-5 p-5'
                  : ''
              }`}
            >
              <div>
                <div className="text-xs text-slate-400">Offer ID & Title</div>
                <div className="font-mono text-xs text-emerald-400 mt-0.5">{offer.offerId}</div>
                <div className="font-medium text-slate-100">{offer.title}</div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Minimum spend rule</div>
                <div className="font-mono text-slate-100 mt-0.5 tabular-nums">
                  {formatCurrency(offer.minimumSpend, offer.currency)}
                </div>
                <div className="text-xs text-slate-400">
                  Tax incl: {offer.minimumSpendIncludesTax ? 'Yes' : 'No'} · Service incl:{' '}
                  {offer.minimumSpendIncludesServiceCharge ? 'Yes' : 'No'}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Valid window</div>
                <div className="font-mono text-xs text-slate-100 mt-0.5 tabular-nums">
                  {offer.validFrom} to {offer.validUntil}
                </div>
                <div className="text-xs text-slate-400">
                  {offer.validHours.start}–{offer.validHours.end} · {offer.validDays.join(', ')}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Exclusions</div>
                <div className="text-slate-200 mt-0.5 text-xs">
                  {offer.excludedCategories.join(', ') || 'None'}
                </div>
                <div className="text-xs text-slate-400 mt-0.5">
                  Dine-in only: {offer.dineInOnly ? 'Yes' : 'No'} · Stackable:{' '}
                  {offer.stackableWithOtherOffers ? 'Yes' : 'No'}
                </div>
              </div>
              <div className="md:col-span-2">
                <div className="text-xs text-slate-400">Published terms summary</div>
                <p className="text-xs text-slate-200 leading-relaxed mt-0.5">
                  {offer.termsSummary}
                </p>
              </div>
            </div>
          ) : null}

          {evidenceTab === 'bill' && bill ? (
            <div
              className={`space-y-4 ${
                highlightedSourceId === bill.billId ? 'bg-emerald-500/[0.06] -m-5 p-5' : ''
              }`}
            >
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                <div>
                  <div className="text-xs text-slate-400">Bill ID / Order type</div>
                  <div className="font-mono text-xs text-emerald-400 mt-0.5">{bill.billId}</div>
                  <div className="text-xs font-medium text-slate-100">{bill.orderType}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Timestamp</div>
                  <div className="font-mono text-xs text-slate-100 mt-0.5 tabular-nums">
                    {bill.transactionTimestamp}
                  </div>
                  <div className="text-xs text-slate-400">{bill.dayOfWeek}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Subtotal / Tax / Service</div>
                  <div className="font-mono text-xs text-slate-200 mt-0.5 tabular-nums">
                    {formatCurrency(bill.subtotal, bill.currency)} /{' '}
                    {formatCurrency(bill.taxAmount, bill.currency)} /{' '}
                    {formatCurrency(bill.serviceCharge, bill.currency)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Total paid</div>
                  <div className="font-mono text-sm font-semibold text-slate-50 mt-0.5 tabular-nums">
                    {formatCurrency(bill.totalPaid, bill.currency)}
                  </div>
                  <div className="text-xs text-slate-400">
                    Complete: {bill.receiptComplete ? 'Yes' : 'No'}
                  </div>
                </div>
              </div>

              <div className="text-xs text-slate-300 border-t border-slate-800/80 pt-3">
                <strong className="font-medium text-slate-100">POS note:</strong> {bill.posSyncNote}
              </div>

              {bill.items.length > 0 ? (
                <div className="overflow-x-auto rounded-md border border-slate-800/80">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-900/70 border-b border-slate-800/80 text-slate-400">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Item</th>
                        <th className="py-2.5 px-3 font-medium">Category</th>
                        <th className="py-2.5 px-3 font-medium text-right">Qty</th>
                        <th className="py-2.5 px-3 font-medium text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {bill.items.map((item, i) => (
                        <tr key={i}>
                          <td className="py-2.5 px-3 text-slate-100">
                            {item.name}
                            {item.excludedCandidate ? (
                              <span className="ml-2 text-amber-300 font-medium">
                                (exclusion candidate)
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2.5 px-3 text-slate-400">{item.category}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-200 tabular-nums">
                            {item.quantity}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-200 tabular-nums">
                            {formatCurrency(item.totalPrice, bill.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-md p-3">
                  No itemized line items available on {bill.billId}.
                </div>
              )}
            </div>
          ) : null}

          {evidenceTab === 'past' ? (
            pastCases.length === 0 ? (
              <p className="text-xs text-slate-400">No historical precedent cases matched.</p>
            ) : (
              <div className="divide-y divide-slate-800/60">
                {pastCases.map((pc) => (
                  <div
                    key={pc.caseId}
                    className={`py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2 ${
                      highlightedSourceId === pc.caseId
                        ? 'bg-emerald-500/[0.06] px-3 -mx-3 rounded'
                        : ''
                    }`}
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-mono text-xs text-slate-400">
                        {pc.caseId} · {pc.merchantName} · {pc.resolvedDate}
                      </div>
                      <div className="text-sm text-slate-100">{pc.summary}</div>
                      <div className="text-xs text-slate-400">Key factor: {pc.keyFactor}</div>
                    </div>
                    <DecisionText decision={pc.decision} />
                  </div>
                ))}
              </div>
            )
          ) : null}

          {evidenceTab === 'attached' ? (
            disputeCase.attachedEvidence.length === 0 ? (
              <p className="text-xs text-slate-400">
                No supplemental evidence has been attached to this dispute yet. Use the Attach
                supplemental evidence panel on the right to introduce new evidence and test
                re-evaluation.
              </p>
            ) : (
              <div className="divide-y divide-slate-800/60">
                {disputeCase.attachedEvidence.map((ev) => (
                  <div
                    key={ev.evidenceId}
                    className={`py-3 space-y-1.5 ${
                      highlightedSourceId === ev.evidenceId
                        ? 'bg-emerald-500/[0.06] px-3 -mx-3 rounded'
                        : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-mono text-xs text-emerald-400">
                        {ev.evidenceId} · {ev.sourceType} · Reliability: {ev.reliability}
                      </div>
                      <div className="text-xs text-slate-400">
                        Submitted by {ev.submittedBy}
                      </div>
                    </div>
                    <div className="text-sm font-medium text-slate-100">{ev.title}</div>
                    <p className="text-xs text-slate-300 leading-relaxed">{ev.summary}</p>
                    <p className="text-xs text-slate-400">{ev.contradictsOrClarifies}</p>
                  </div>
                ))}
              </div>
            )
          ) : null}
        </div>
      </section>
    </div>
  );
}
