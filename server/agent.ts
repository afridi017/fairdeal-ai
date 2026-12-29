import type {
  BillRecord,
  ConflictRecord,
  DecisionType,
  DeterministicValidationReport,
  DisputeCase,
  EvidenceCitation,
  NewEvidenceItem,
  OfferRecord,
  PastCaseRecord,
  ValidationCheckItem,
} from '../shared/types.js';
import { getGeminiClient, INVESTIGATION_MODEL } from './gemini.js';

const EXPLANATION_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    complaintSummary: { type: 'string' },
    decision: {
      type: 'string',
      enum: ['ELIGIBLE', 'NOT_ELIGIBLE', 'NEEDS_HUMAN_REVIEW', 'INSUFFICIENT_EVIDENCE'],
    },
    confidence: { type: 'integer' },
    confidenceRationale: { type: 'string' },
    checks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: {
            type: 'string',
            enum: ['minimumSpend', 'expiry', 'validDays', 'exclusions', 'consistency'],
          },
          label: { type: 'string' },
          status: { type: 'string', enum: ['PASS', 'FAIL', 'WARNING', 'UNKNOWN'] },
          finding: { type: 'string' },
          citedSources: { type: 'array', items: { type: 'string' } },
        },
        required: ['key', 'label', 'status', 'finding', 'citedSources'],
      },
    },
    reasoningSummary: { type: 'string' },
    stepByStepReasoning: { type: 'array', items: { type: 'string' } },
    citations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          sourceType: {
            type: 'string',
            enum: ['OFFER', 'BILL', 'PAST_CASE', 'NEW_EVIDENCE', 'COMPARISON'],
          },
          sourceId: { type: 'string' },
          field: { type: 'string' },
          excerpt: { type: 'string' },
          relevance: { type: 'string' },
        },
        required: ['sourceType', 'sourceId', 'field', 'excerpt', 'relevance'],
      },
    },
    missingEvidence: { type: 'array', items: { type: 'string' } },
    conflictingRecords: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          field: { type: 'string' },
          sourceA: { type: 'string' },
          valueA: { type: 'string' },
          sourceB: { type: 'string' },
          valueB: { type: 'string' },
          severity: { type: 'string', enum: ['HIGH', 'MEDIUM', 'LOW'] },
          explanation: { type: 'string' },
        },
        required: ['id', 'field', 'sourceA', 'valueA', 'sourceB', 'valueB', 'severity', 'explanation'],
      },
    },
    recommendedAction: { type: 'string' },
    changeExplanation: {
      type: 'object',
      properties: {
        decisionChanged: { type: 'boolean' },
        whatChanged: { type: 'string' },
        resolvedConflicts: { type: 'array', items: { type: 'string' } },
        newlyDetectedIssues: { type: 'array', items: { type: 'string' } },
        updatedFactors: { type: 'array', items: { type: 'string' } },
      },
      required: [
        'decisionChanged',
        'whatChanged',
        'resolvedConflicts',
        'newlyDetectedIssues',
        'updatedFactors',
      ],
    },
  },
  required: [
    'complaintSummary',
    'decision',
    'confidence',
    'confidenceRationale',
    'checks',
    'reasoningSummary',
    'stepByStepReasoning',
    'citations',
    'missingEvidence',
    'conflictingRecords',
    'recommendedAction',
  ],
};

const SYSTEM_INSTRUCTION = `You are the reasoning and explanation layer of FairDeal AI (Bogo Liv Offer Dispute & Trust Resolution Agent).

STRICT RULES:
1. Deterministic TypeScript business rules have already evaluated offer expiration, valid days, minimum transaction value, discount limits, excluded products, transaction date, duplicate evidence, missing evidence, and conflicting transaction records.
2. NEVER contradict or override the deterministic rule findings or fabricate transaction records, dates, amounts, or citations.
3. If critical conflicting records exist (e.g., customer bill says Saturday while merchant POS settlement says Friday), you MUST recommend NEEDS_HUMAN_REVIEW and explain the exact contradiction neutrally.
4. If core records (e.g., itemized receipt) are missing, you MUST recommend INSUFFICIENT_EVIDENCE.
5. Never claim money was transferred, rewards were issued, or customers/merchants were contacted. Every recommendedAction must ask for explicit human approval.
6. When re-evaluating with new evidence, clearly compare the prior decision against the updated deterministic rule results and explain exactly what changed and why.`;

export interface GeminiExplanationOutput {
  complaintSummary: string;
  decision: DecisionType;
  confidence: number;
  confidenceRationale: string;
  checks: ValidationCheckItem[];
  reasoningSummary: string;
  stepByStepReasoning: string[];
  citations: EvidenceCitation[];
  missingEvidence: string[];
  conflictingRecords: ConflictRecord[];
  recommendedAction: string;
  changeExplanation?: {
    decisionChanged: boolean;
    whatChanged: string;
    resolvedConflicts: string[];
    newlyDetectedIssues: string[];
    updatedFactors: string[];
  };
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const status =
        (err as { status?: number; statusCode?: number })?.status ??
        (err as { status?: number; statusCode?: number })?.statusCode;
      const retryable = status === 429 || status === 503 || status === 500;
      if (!retryable || attempt === maxRetries) throw err;
      await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

/**
 * Gemini reasoning & explanation layer.
 * Receives verified tool data + deterministic TypeScript rule validation report
 * and produces grounded natural-language explanations and structured citations.
 */
export async function explainInvestigationWithGemini(params: {
  disputeCase: DisputeCase;
  offer: OfferRecord | null;
  bill: BillRecord | null;
  pastCases: PastCaseRecord[];
  supplementalEvidence: NewEvidenceItem[];
  deterministicValidation: DeterministicValidationReport;
  isReevaluation: boolean;
  reevalSummaryContext: string;
}): Promise<GeminiExplanationOutput> {
  const ai = getGeminiClient();

const prompt = `Explain the following dispute investigation using ONLY the verified facts below. Keep all prose concise (1-2 sentences per field, max 4 reasoning steps, max 4 citations).

CASE: ${params.disputeCase.caseId} — ${params.disputeCase.title}
Customer: ${params.disputeCase.customerName}, Claim: ${params.disputeCase.currency} ${params.disputeCase.customerClaimAmount}, Merchant: ${params.disputeCase.merchantName}
Complaint: "${params.disputeCase.customerComplaint}"
Merchant Statement: "${params.disputeCase.merchantStatement}"

OFFER (${params.offer?.offerId ?? 'MISSING'}): ${params.offer ? `${params.offer.title}, valid ${params.offer.validFrom}..${params.offer.validUntil}, days=${params.offer.validDays.join('/')}, minSpend=${params.offer.minimumSpend}, maxDiscount=${params.offer.maxDiscountAmount}, blackouts=${params.offer.blackoutDates.join(',') || 'none'}, exclusions=${params.offer.excludedCategories.join(',') || 'none'}` : 'MISSING'}
BILL (${params.bill?.billId ?? 'MISSING'}): ${params.bill ? `${params.bill.dayOfWeek} ${params.bill.transactionTimestamp}, orderType=${params.bill.orderType}, subtotal=${params.bill.subtotal}, total=${params.bill.totalPaid}, complete=${params.bill.receiptComplete}, note=${params.bill.posSyncNote}` : 'MISSING'}
PRECEDENTS: ${params.pastCases.map((p) => `${p.caseId}(${p.decision}: ${p.keyFactor})`).join(' | ') || 'None'}
SUPPLEMENTAL EVIDENCE: ${params.supplementalEvidence.map((e) => `${e.evidenceId} [${e.sourceType}] ${e.title}: ${e.summary}`).join(' | ') || 'None'}

DETERMINISTIC VALIDATION (AUTHORITATIVE):
baselineDecision=${params.deterministicValidation.baselineDecision}
baselineReason=${params.deterministicValidation.baselineReason}
hasCriticalConflict=${params.deterministicValidation.hasCriticalConflict}
rules=${params.deterministicValidation.rules.map((r) => `${r.rule}:${r.status}(${r.actual})`).join(', ')}
conflicts=${JSON.stringify(params.deterministicValidation.conflicts)}
missingEvidence=${JSON.stringify(params.deterministicValidation.missingEvidence)}
${
  params.isReevaluation
    ? `RE-EVALUATION CONTEXT (MUST populate changeExplanation):\n${params.reevalSummaryContext}`
    : ''
}

Output JSON aligned strictly with baselineDecision=${params.deterministicValidation.baselineDecision}. Never fabricate records or claim external payouts/messages occurred.`;

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: INVESTIGATION_MODEL,
      input: prompt,
      system_instruction: SYSTEM_INSTRUCTION,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: EXPLANATION_RESPONSE_SCHEMA,
      },
      generation_config: { thinking_level: 'minimal' },
      store: false,
    })
  );

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Gemini reasoning layer returned empty output.');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error('Gemini reasoning layer returned malformed JSON.');
  }

  const allowedDecisions: DecisionType[] = [
    'ELIGIBLE',
    'NOT_ELIGIBLE',
    'NEEDS_HUMAN_REVIEW',
    'INSUFFICIENT_EVIDENCE',
  ];
  const decision = allowedDecisions.includes(parsed.decision as DecisionType)
    ? (parsed.decision as DecisionType)
    : params.deterministicValidation.baselineDecision;

  const confidenceRaw = Number(parsed.confidence);
  const confidence = Number.isFinite(confidenceRaw)
    ? Math.max(0, Math.min(100, Math.round(confidenceRaw)))
    : 50;

  return {
    complaintSummary: String(parsed.complaintSummary ?? params.disputeCase.customerComplaint),
    decision,
    confidence,
    confidenceRationale: String(
      parsed.confidenceRationale ?? 'Confidence derived from verified evidence consistency.'
    ),
    checks: Array.isArray(parsed.checks)
      ? (parsed.checks as ValidationCheckItem[])
      : [],
    reasoningSummary: String(
      parsed.reasoningSummary ?? params.deterministicValidation.baselineReason
    ),
    stepByStepReasoning: Array.isArray(parsed.stepByStepReasoning)
      ? (parsed.stepByStepReasoning as string[])
      : [],
    citations: Array.isArray(parsed.citations)
      ? (parsed.citations as EvidenceCitation[])
      : [],
    missingEvidence: Array.isArray(parsed.missingEvidence)
      ? (parsed.missingEvidence as string[])
      : [],
    conflictingRecords: Array.isArray(parsed.conflictingRecords)
      ? (parsed.conflictingRecords as ConflictRecord[])
      : [],
    recommendedAction: String(
      parsed.recommendedAction ??
        'Submit recommendation to a human reviewer for explicit sign-off.'
    ),
    changeExplanation: parsed.changeExplanation as GeminiExplanationOutput['changeExplanation'],
  };
}
