import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';

export function SettingsPage() {
  const [health, setHealth] = useState<{
    status: string;
    service: string;
    environment?: string;
    timestamp: string;
    uptimeSeconds: number;
    mode?: 'vertex-ai' | 'gemini-api-dev' | 'unconfigured';
    auth?: 'adc' | 'api-key-dev' | 'none';
    enterpriseFlag?: boolean;
    vertexProjectConfigured?: boolean;
    vertexLocation?: string | null;
    model?: string;
    geminiConfigured: boolean;
    humanApprovalEnforced: boolean;
  } | null>(null);
  const [schemas, setSchemas] = useState<{
    tools: Record<
      string,
      {
        name: string;
        description: string;
        inputSchema: Record<string, unknown>;
        outputSchema: Record<string, unknown>;
      }
    >;
    structuredDecisionSchema: Record<string, unknown>;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedTool, setExpandedTool] = useState<string | null>('compareEvidence');

  async function loadSettingsData() {
    setLoading(true);
    setError(null);
    try {
      const [h, s] = await Promise.all([api.getHealth(), api.getToolSchemas()]);
      setHealth(h);
      setSchemas(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load platform configuration.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSettingsData();
  }, []);

  return (
    <div className="space-y-6 fd-animate-rise">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-50">
            Settings & governance
          </h1>
          <p className="mt-1.5 text-sm text-slate-400 max-w-2xl">
            Inspect active human-control policies, backend health, and structured JSON Schema contracts for all five investigation tools.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadSettingsData()}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-900/90 border border-slate-800 rounded-md hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error ? (
        <div className="fd-surface border-rose-500/30 rounded-lg p-5 text-sm text-rose-300">
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Governance Policy */}
        <section className="fd-surface rounded-lg p-6 space-y-4">
          <div className="flex items-center gap-2 text-slate-100">
            <ShieldCheck className="h-4.5 w-4.5 text-emerald-400 shrink-0" />
            <h2 className="text-base font-semibold">Operational safeguards</h2>
          </div>

          <div className="divide-y divide-slate-800/70 text-sm">
            {[
              {
                label: 'Human approval enforcement',
                value: health?.humanApprovalEnforced ? 'Required on all cases' : 'Checking...',
              },
              {
                label: 'Automated payouts & wallet transfers',
                value: 'Disabled by policy',
              },
              {
                label: 'Automated customer / merchant messaging',
                value: 'Disabled by policy',
              },
              {
                label: 'Critical conflict routing',
                value: 'Always escalates to NEEDS_HUMAN_REVIEW',
              },
              {
                label: 'Missing core evidence routing',
                value: 'Always returns INSUFFICIENT_EVIDENCE',
              },
            ].map((row) => (
              <div key={row.label} className="py-3 flex items-center justify-between gap-4">
                <span className="text-slate-300">{row.label}</span>
                <span className="text-xs font-medium text-emerald-300 text-right">{row.value}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Backend Runtime */}
        <section className="fd-surface rounded-lg p-6 space-y-4">
          <div className="flex items-center gap-2 text-slate-100">
            <Lock className="h-4.5 w-4.5 text-emerald-400 shrink-0" />
            <h2 className="text-base font-semibold">Service configuration</h2>
          </div>

          <div className="divide-y divide-slate-800/70 text-sm">
            {[
              { label: 'Service name', value: health?.service ?? 'fairdeal-ai' },
              {
                label: 'Backend status',
                value: health?.status === 'ok' ? 'Reachable' : loading ? 'Checking...' : 'Unavailable',
              },
              {
                label: 'Reasoning backend',
                value:
                  health?.mode === 'vertex-ai'
                    ? `Vertex AI · ADC (${health.vertexLocation ?? 'global'})`
                    : health?.mode === 'gemini-api-dev'
                      ? 'Development preview (non-prod)'
                      : health?.geminiConfigured
                        ? 'Configured server-side'
                        : 'Not configured',
              },
              {
                label: 'Active model',
                value: health?.model ?? '—',
              },
              {
                label: 'Audit persistence',
                value: 'server/data/runtime_state.json',
              },
              {
                label: 'Last verified',
                value: health ? formatDateTime(health.timestamp) : '—',
              },
            ].map((row) => (
              <div key={row.label} className="py-3 flex items-center justify-between gap-4">
                <span className="text-slate-300">{row.label}</span>
                <span className="font-mono text-xs text-slate-200 tabular-nums text-right">
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Tool Schema Contracts */}
      <section className="fd-surface rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800/80">
          <h2 className="text-base font-semibold text-slate-100">
            Investigation tool JSON Schema contracts
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Runtime-validated input and output schemas loaded live from <span className="font-mono">/api/tools/schemas</span>.
          </p>
        </div>

        {schemas ? (
          <div className="divide-y divide-slate-800/70">
            {Object.values(schemas.tools).map((tool) => {
              const isOpen = expandedTool === tool.name;
              return (
                <div key={tool.name}>
                  <button
                    type="button"
                    onClick={() => setExpandedTool(isOpen ? null : tool.name)}
                    className="w-full px-6 py-4 text-left flex items-start justify-between gap-4 hover:bg-slate-800/35 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 text-emerald-400 mt-0.5 shrink-0" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-slate-500 mt-0.5 shrink-0" />
                      )}
                      <div>
                        <div className="font-mono text-sm font-semibold text-slate-100">
                          {tool.name}()
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                          {tool.description}
                        </p>
                      </div>
                    </div>
                  </button>
                  {isOpen ? (
                    <div className="px-12 pb-5 grid grid-cols-1 lg:grid-cols-2 gap-4">
                      <div>
                        <div className="text-[11px] font-medium text-slate-400 mb-1.5">
                          Input schema
                        </div>
                        <pre className="text-[11px] font-mono bg-[#060B16] border border-slate-800 text-slate-200 rounded-md p-3 overflow-x-auto max-h-64">
                          {JSON.stringify(tool.inputSchema, null, 2)}
                        </pre>
                      </div>
                      <div>
                        <div className="text-[11px] font-medium text-slate-400 mb-1.5">
                          Output schema
                        </div>
                        <pre className="text-[11px] font-mono bg-[#060B16] border border-slate-800 text-slate-200 rounded-md p-3 overflow-x-auto max-h-64">
                          {JSON.stringify(tool.outputSchema, null, 2)}
                        </pre>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-6 text-xs text-slate-400">Loading tool contracts...</div>
        )}
      </section>
    </div>
  );
}
