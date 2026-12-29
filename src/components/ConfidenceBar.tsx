import type { DecisionType } from '../../shared/types';

export function ConfidenceBar({
  confidence,
  decision,
  rationale,
  compact = false,
}: {
  confidence: number | null | undefined;
  decision?: DecisionType | null;
  rationale?: string;
  compact?: boolean;
}) {
  if (confidence === null || confidence === undefined) {
    return (
      <span className="font-mono text-xs text-slate-500 tabular-nums">—</span>
    );
  }

  const clamped = Math.max(0, Math.min(100, Math.round(confidence)));
  const barColor =
    decision === 'ELIGIBLE'
      ? 'bg-emerald-500'
      : decision === 'NOT_ELIGIBLE'
        ? 'bg-rose-500'
        : decision === 'NEEDS_HUMAN_REVIEW'
          ? 'bg-amber-400'
          : clamped >= 75
            ? 'bg-emerald-500'
            : clamped >= 50
              ? 'bg-amber-400'
              : 'bg-slate-400';

  if (compact) {
    return (
      <div className="flex items-center justify-end gap-2 min-w-[88px]">
        <div className="h-1.5 w-12 overflow-hidden bg-slate-800 rounded-sm">
          <div
            className={`h-full transition-all duration-300 ${barColor}`}
            style={{ width: `${clamped}%` }}
          />
        </div>
        <span className="font-mono text-xs font-medium text-slate-200 tabular-nums w-8 text-right">
          {clamped}%
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-slate-400">Agent confidence</span>
        <span className="font-mono text-2xl font-semibold tracking-tight text-slate-50 tabular-nums">
          {clamped}%
        </span>
      </div>
      <div
        className="h-2 w-full overflow-hidden bg-slate-800/90 rounded-sm"
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Investigation confidence"
      >
        <div
          className={`h-full transition-all duration-300 ${barColor}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
      {rationale ? (
        <p className="text-xs leading-relaxed text-slate-400">{rationale}</p>
      ) : null}
    </div>
  );
}
