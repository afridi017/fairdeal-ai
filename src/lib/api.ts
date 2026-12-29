import type {
  AuditLogEntry,
  BillRecord,
  DashboardResponse,
  DecisionType,
  DisputeCase,
  EvidenceComparisonResult,
  InvestigationResult,
  NewEvidenceItem,
  OfferRecord,
  PastCaseRecord,
} from '../../shared/types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const target = `${API_BASE}${url}`;
  const response = await fetch(target, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  const data = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

export interface CaseDetailResponse {
  disputeCase: DisputeCase;
  offer: OfferRecord | null;
  bill: BillRecord | null;
  pastCases: PastCaseRecord[];
  comparison: EvidenceComparisonResult;
  availableEvidence: NewEvidenceItem[];
  auditLogs: AuditLogEntry[];
}

export interface EvidenceExplorerResponse {
  offers: OfferRecord[];
  bills: BillRecord[];
  pastCases: PastCaseRecord[];
  newEvidence: NewEvidenceItem[];
}

export const api = {
  getDashboard: () => requestJson<DashboardResponse>('/api/dashboard'),

  getCases: (params?: {
    q?: string;
    status?: string;
    decision?: string;
    priority?: string;
    issueType?: string;
  }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.status && params.status !== 'ALL') sp.set('status', params.status);
    if (params?.decision && params.decision !== 'ALL') sp.set('decision', params.decision);
    if (params?.priority && params.priority !== 'ALL') sp.set('priority', params.priority);
    if (params?.issueType && params.issueType !== 'ALL') sp.set('issueType', params.issueType);
    const qs = sp.toString();
    return requestJson<{ cases: DisputeCase[]; total: number }>(`/api/cases${qs ? `?${qs}` : ''}`);
  },

  getCaseDetail: (caseId: string) =>
    requestJson<CaseDetailResponse>(`/api/cases/${encodeURIComponent(caseId)}`),

  investigateCase: (caseId: string) =>
    requestJson<{
      disputeCase: DisputeCase;
      investigation: InvestigationResult;
      auditLogs: AuditLogEntry[];
    }>(`/api/cases/${encodeURIComponent(caseId)}/investigate`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  attachEvidence: (
    caseId: string,
    payload:
      | { evidenceId: string }
      | {
          customEvidence: {
            sourceType: NewEvidenceItem['sourceType'];
            title: string;
            submittedBy: NewEvidenceItem['submittedBy'];
            reliability: NewEvidenceItem['reliability'];
            summary: string;
            contradictsOrClarifies?: string;
            verifiedFields?: Record<string, string | number | boolean | null>;
          };
        }
  ) =>
    requestJson<{
      disputeCase: DisputeCase;
      attachedEvidence: NewEvidenceItem;
      comparison: EvidenceComparisonResult;
      auditLogs: AuditLogEntry[];
    }>(`/api/cases/${encodeURIComponent(caseId)}/evidence`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  reevaluateCase: (caseId: string, newEvidenceId?: string) =>
    requestJson<{
      disputeCase: DisputeCase;
      investigation: InvestigationResult;
      auditLogs: AuditLogEntry[];
    }>(`/api/cases/${encodeURIComponent(caseId)}/reevaluate`, {
      method: 'POST',
      body: JSON.stringify({ newEvidenceId }),
    }),

  approveCase: (
    caseId: string,
    payload: {
      reviewerName: string;
      reviewerRole?: string;
      notes?: string;
      decision?: DecisionType;
    }
  ) =>
    requestJson<{
      disputeCase: DisputeCase;
      notice: string;
      auditLogs: AuditLogEntry[];
    }>(`/api/cases/${encodeURIComponent(caseId)}/approve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  requestReview: (
    caseId: string,
    payload: { reviewerName: string; reviewerRole?: string; reason: string }
  ) =>
    requestJson<{
      disputeCase: DisputeCase;
      auditLogs: AuditLogEntry[];
    }>(`/api/cases/${encodeURIComponent(caseId)}/request-review`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getAuditLogs: (params?: { caseId?: string; actor?: string; action?: string }) => {
    const sp = new URLSearchParams();
    if (params?.caseId) sp.set('caseId', params.caseId);
    if (params?.actor && params.actor !== 'ALL') sp.set('actor', params.actor);
    if (params?.action && params.action !== 'ALL') sp.set('action', params.action);
    const qs = sp.toString();
    return requestJson<{ auditLogs: AuditLogEntry[]; total: number }>(
      `/api/audit${qs ? `?${qs}` : ''}`
    );
  },

  getEvidenceCatalog: () => requestJson<EvidenceExplorerResponse>('/api/evidence'),

  getHealth: () =>
    requestJson<{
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
    }>('/api/health'),

  getToolSchemas: () =>
    requestJson<{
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
    }>('/api/tools/schemas'),
};
