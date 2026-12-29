import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import type { AuditLogEntry } from '../../shared/types';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';

export function AuditTrailPage({
  onOpenCase,
}: {
  onOpenCase: (caseId: string) => void;
}) {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actorFilter, setActorFilter] = useState('ALL');
  const [caseFilter, setCaseFilter] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  async function fetchLogs() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAuditLogs({
        actor: actorFilter,
        caseId: caseFilter.trim() || undefined,
      });
      setLogs(res.auditLogs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load activity logs.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchLogs();
  }, [actorFilter]);

  return (
    <div className="space-y-6 fd-animate-rise">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-50">
            Activity logs & audit trail
          </h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Immutable log of every tool call, investigation run, evidence upload, decision revision, and human approval.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchLogs()}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-900/70 border border-slate-700/80 rounded-md hover:bg-slate-800 hover:border-slate-600 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Filters */}
      <div className="fd-surface rounded-lg p-4 flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          value={caseFilter}
          onChange={(e) => setCaseFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void fetchLogs();
          }}
          placeholder="Filter by exact Case ID (e.g. DSP-2026-109)..."
          className="flex-1 h-10 px-3 text-sm font-mono bg-slate-950/70 border border-slate-700/80 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/70 focus:ring-2 focus:ring-emerald-500/20"
        />
        <select
          aria-label="Filter by actor"
          value={actorFilter}
          onChange={(e) => setActorFilter(e.target.value)}
          className="h-10 px-3 text-sm bg-slate-950/70 border border-slate-700/80 rounded-md text-slate-100 focus:outline-none focus:border-emerald-500/70 focus:ring-2 focus:ring-emerald-500/20"
        >
          <option value="ALL">All actors</option>
          <option value="AGENT">Agent</option>
          <option value="TOOL">Tool</option>
          <option value="HUMAN">Human reviewer</option>
          <option value="SYSTEM">System</option>
        </select>
        <button
          type="button"
          onClick={() => void fetchLogs()}
          className="h-10 px-4 text-sm font-semibold text-[#052016] bg-emerald-400 hover:bg-emerald-300 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          Apply
        </button>
      </div>

      {error ? (
        <div className="fd-surface border-rose-500/30 rounded-lg p-4 text-sm text-rose-300">
          {error}
        </div>
      ) : null}

      <div className="fd-surface rounded-lg overflow-hidden">
        {loading && logs.length === 0 ? (
          <div className="p-8 space-y-3 animate-pulse">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-11 bg-slate-800/60 rounded" />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            No audit events match your filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/60">
            {logs.map((entry) => {
              const isOpen = expandedId === entry.id;
              return (
                <div key={entry.id} className="text-sm">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : entry.id)}
                    className="w-full px-5 py-3.5 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-800/35 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {entry.metadata ? (
                        isOpen ? (
                          <ChevronDown className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-slate-500 shrink-0 mt-0.5" />
                        )
                      ) : (
                        <span className="w-4 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-slate-100 leading-snug">{entry.summary}</div>
                        <div className="text-xs font-mono text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                          <span className="text-slate-300">{entry.actor}</span>
                          <span aria-hidden="true" className="text-slate-600">
                            ·
                          </span>
                          <span>{entry.action.replaceAll('_', ' ')}</span>
                          {entry.caseId ? (
                            <>
                              <span aria-hidden="true" className="text-slate-600">
                                ·
                              </span>
                              <span
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenCase(entry.caseId!);
                                }}
                                className="text-emerald-400 hover:text-emerald-300 hover:underline cursor-pointer"
                              >
                                {entry.caseId}
                              </span>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <span className="font-mono text-xs text-slate-500 whitespace-nowrap shrink-0 tabular-nums pl-6 sm:pl-0">
                      {formatDateTime(entry.timestamp)}
                    </span>
                  </button>
                  {isOpen && entry.metadata ? (
                    <div className="px-11 pb-4">
                      <pre className="text-xs font-mono text-emerald-200 bg-[#050914] border border-slate-800 rounded-md p-3.5 overflow-x-auto max-h-64">
                        {JSON.stringify(entry.metadata, null, 2)}
                      </pre>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
