import type { CaseStatus, CheckStatus, DecisionType, PriorityLevel } from '../../shared/types';

export function formatCurrency(amount: number, currency = 'PKR'): string {
  return `${currency} ${amount.toLocaleString('en-US', {
    maximumFractionDigits: 0,
  })}`;
}

export function formatDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return iso;
  }
}

export function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export function decisionLabel(decision: DecisionType | null | undefined): string {
  switch (decision) {
    case 'ELIGIBLE':
      return 'Eligible';
    case 'NOT_ELIGIBLE':
      return 'Not eligible';
    case 'NEEDS_HUMAN_REVIEW':
      return 'Needs human review';
    case 'INSUFFICIENT_EVIDENCE':
      return 'Insufficient evidence';
    default:
      return 'Pending investigation';
  }
}

export function decisionColorClass(decision: DecisionType | null | undefined): string {
  switch (decision) {
    case 'ELIGIBLE':
      return 'text-emerald-400';
    case 'NOT_ELIGIBLE':
      return 'text-rose-400';
    case 'NEEDS_HUMAN_REVIEW':
      return 'text-amber-300';
    case 'INSUFFICIENT_EVIDENCE':
      return 'text-slate-300';
    default:
      return 'text-slate-400';
  }
}

export function decisionBarClass(decision: DecisionType | 'UNINVESTIGATED'): string {
  switch (decision) {
    case 'ELIGIBLE':
      return 'bg-emerald-500';
    case 'NOT_ELIGIBLE':
      return 'bg-rose-500';
    case 'NEEDS_HUMAN_REVIEW':
      return 'bg-amber-400';
    case 'INSUFFICIENT_EVIDENCE':
      return 'bg-slate-400';
    default:
      return 'bg-slate-700';
  }
}

export function statusLabel(status: CaseStatus): string {
  switch (status) {
    case 'OPEN':
      return 'Open';
    case 'INVESTIGATING':
      return 'Investigating';
    case 'AWAITING_APPROVAL':
      return 'Awaiting approval';
    case 'HUMAN_REVIEW_REQUESTED':
      return 'Escalated for review';
    case 'RESOLVED':
      return 'Resolved';
  }
}

export function priorityLabel(priority: PriorityLevel): string {
  switch (priority) {
    case 'CRITICAL':
      return 'Critical';
    case 'HIGH':
      return 'High';
    case 'MEDIUM':
      return 'Medium';
    case 'LOW':
      return 'Low';
  }
}

export function issueTypeLabel(issueType: string): string {
  return issueType
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function checkStatusLabel(status: CheckStatus): string {
  switch (status) {
    case 'PASS':
      return 'Passed';
    case 'FAIL':
      return 'Failed';
    case 'WARNING':
      return 'Conflict / review';
    case 'UNKNOWN':
      return 'Missing data';
  }
}

export function checkStatusColor(status: CheckStatus): string {
  switch (status) {
    case 'PASS':
      return 'text-emerald-400';
    case 'FAIL':
      return 'text-rose-400';
    case 'WARNING':
      return 'text-amber-300';
    case 'UNKNOWN':
      return 'text-slate-400';
  }
}
