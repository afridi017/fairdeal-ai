import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  XCircle,
} from 'lucide-react';
import type { CheckStatus, DecisionType } from '../../shared/types';
import {
  checkStatusColor,
  checkStatusLabel,
  decisionColorClass,
  decisionLabel,
} from '../lib/format';

export function DecisionText({
  decision,
  className = '',
}: {
  decision: DecisionType | null | undefined;
  className?: string;
}) {
  const color = decisionColorClass(decision);
  const label = decisionLabel(decision);

  const Icon =
    decision === 'ELIGIBLE'
      ? CheckCircle2
      : decision === 'NOT_ELIGIBLE'
        ? XCircle
        : decision === 'NEEDS_HUMAN_REVIEW'
          ? AlertTriangle
          : decision === 'INSUFFICIENT_EVIDENCE'
            ? HelpCircle
            : Clock;

  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-medium tracking-[0.005em] whitespace-nowrap ${color} ${className}`}>
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function CheckStatusText({ status }: { status: CheckStatus }) {
  const color = checkStatusColor(status);
  const label = checkStatusLabel(status);

  const Icon =
    status === 'PASS'
      ? CheckCircle2
      : status === 'FAIL'
        ? XCircle
        : status === 'WARNING'
          ? AlertTriangle
          : HelpCircle;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${color}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
