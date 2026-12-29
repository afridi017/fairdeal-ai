export type DecisionType =
  | 'ELIGIBLE'
  | 'NOT_ELIGIBLE'
  | 'NEEDS_HUMAN_REVIEW'
  | 'INSUFFICIENT_EVIDENCE';

export type CaseStatus =
  | 'OPEN'
  | 'INVESTIGATING'
  | 'AWAITING_APPROVAL'
  | 'HUMAN_REVIEW_REQUESTED'
  | 'RESOLVED';

export type PriorityLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type CheckStatus = 'PASS' | 'FAIL' | 'WARNING' | 'UNKNOWN';

export interface OfferRecord {
  offerId: string;
  merchantId: string;
  merchantName: string;
  merchantCategory: string;
  city: string;
  title: string;
  offerType: 'BOGO' | 'PERCENTAGE_OFF' | 'FLAT_DISCOUNT';
  discountDescription: string;
  maxDiscountAmount: number;
  currency: string;
  minimumSpend: number;
  minimumSpendIncludesTax: boolean;
  minimumSpendIncludesServiceCharge: boolean;
  validFrom: string; // ISO date
  validUntil: string; // ISO date
  validDays: string[]; // e.g., ["Monday", "Tuesday", ...]
  validHours: {
    start: string; // "12:00"
    end: string; // "23:00"
  };
  dineInOnly: boolean;
  stackableWithOtherOffers: boolean;
  excludedCategories: string[];
  blackoutDates: string[];
  termsSummary: string;
  redemptionChannel: string;
}

export interface BillLineItem {
  name: string;
  category: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  excludedCandidate?: boolean;
}

export interface BillRecord {
  billId: string;
  merchantId: string;
  merchantName: string;
  customerId: string;
  orderType: 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY' | 'UNKNOWN';
  transactionTimestamp: string; // ISO timestamp with offset
  dayOfWeek: string;
  paymentMethod: string;
  paymentStatus: 'SETTLED' | 'PENDING' | 'VOIDED' | 'PARTIAL';
  posTerminalId: string;
  currency: string;
  subtotal: number;
  taxAmount: number;
  serviceCharge: number;
  packagingFee: number;
  tipAmount: number;
  totalPaid: number;
  discountAppliedOnBill: number;
  otherVoucherApplied: string | null;
  receiptComplete: boolean;
  items: BillLineItem[];
  posSyncNote: string;
  duplicateCheckFlag: boolean;
  relatedBillId?: string | null;
  receiptHash: string | null;
}

export interface PastCaseRecord {
  caseId: string;
  merchantId: string;
  merchantName: string;
  offerId: string;
  issueType: string;
  decision: DecisionType;
  resolvedDate: string;
  summary: string;
  keyFactor: string;
  reviewerRole: string;
}

export interface NewEvidenceItem {
  evidenceId: string;
  suggestedCaseId?: string;
  merchantId?: string;
  sourceType:
    | 'POS_VOID_SLIP'
    | 'POS_SETTLEMENT'
    | 'BANK_SETTLEMENT'
    | 'ITEMIZED_RECEIPT'
    | 'MERCHANT_MEMO'
    | 'APP_TELEMETRY'
    | 'KITCHEN_LOG'
    | 'CUSTOMER_STATEMENT'
    | 'TABLE_RESERVATION';
  title: string;
  submittedBy: 'Customer' | 'Merchant' | 'Payment Processor' | 'Operations';
  submittedAt: string;
  reliability: 'HIGH' | 'MEDIUM' | 'LOW';
  summary: string;
  verifiedFields: Record<string, string | number | boolean | null>;
  contradictsOrClarifies: string;
}

export type RuleKey =
  | 'offerExpiration'
  | 'validDays'
  | 'minimumTransactionValue'
  | 'discountLimits'
  | 'excludedProducts'
  | 'transactionDate'
  | 'duplicateEvidence'
  | 'missingEvidence'
  | 'conflictingTransactionRecords';

export interface RuleEvaluationItem {
  rule: RuleKey;
  label: string;
  status: CheckStatus;
  critical: boolean;
  expected: string;
  actual: string;
  detail: string;
  citedSources: string[];
}

export interface DeterministicValidationReport {
  evaluatedAt: string;
  sourcesChecked: string[];
  rules: RuleEvaluationItem[];
  conflicts: ConflictRecord[];
  missingEvidence: string[];
  duplicateEvidenceIds: string[];
  baselineDecision: DecisionType;
  baselineReason: string;
  computedDiscountAmount: number | null;
  claimedDiscountAmount: number | null;
  discountCapExceeded: boolean;
  hasCriticalConflict: boolean;
  hasMissingCoreEvidence: boolean;
}

export interface StepAuditRecord {
  stepNumber: number;
  toolName: string;
  input: Record<string, unknown>;
  result: Record<string, unknown>;
  timestamp: string;
  reasonForNextStep: string;
}

export interface StructuredDecision {
  decision: DecisionType;
  confidence: number;
  evidence: Array<{
    sourceId: string;
    sourceType: string;
    summary: string;
  }>;
  conflicts: ConflictRecord[];
  missingEvidence: string[];
  explanation: string;
  recommendedAction: string;
  requiresHumanApproval: true;
}

export interface RuleDelta {
  rule: RuleKey;
  label: string;
  previousStatus: CheckStatus;
  newStatus: CheckStatus;
  note: string;
}

export interface EvidenceComparisonResult {
  sourcesEvaluated: string[];
  totalRecords: number;
  minimumSpendCheck: {
    status: CheckStatus;
    requiredAmount: number | null;
    eligibleSpendComputed: number | null;
    grossTotal: number | null;
    includesTax: boolean | null;
    includesServiceCharge: boolean | null;
    detail: string;
  };
  expiryCheck: {
    status: CheckStatus;
    offerValidFrom: string | null;
    offerValidUntil: string | null;
    transactionDate: string | null;
    isBlackoutDate: boolean;
    detail: string;
  };
  validDaysAndHoursCheck: {
    status: CheckStatus;
    validDays: string[];
    validHours: string | null;
    transactionDay: string | null;
    transactionTime: string | null;
    detail: string;
  };
  exclusionsCheck: {
    status: CheckStatus;
    excludedItemsFound: string[];
    dineInViolation: boolean;
    stackingViolation: boolean;
    detail: string;
  };
  consistencyCheck: {
    status: CheckStatus;
    conflicts: ConflictRecord[];
    missingEvidence: string[];
    detail: string;
  };
  precedentMatches: PastCaseRecord[];
}

export interface ValidationCheckItem {
  key: 'minimumSpend' | 'expiry' | 'validDays' | 'exclusions' | 'consistency';
  label: string;
  status: CheckStatus;
  finding: string;
  citedSources: string[];
}

export interface EvidenceCitation {
  sourceType: 'OFFER' | 'BILL' | 'PAST_CASE' | 'NEW_EVIDENCE' | 'COMPARISON';
  sourceId: string;
  field: string;
  excerpt: string;
  relevance: string;
}

export interface ConflictRecord {
  id: string;
  field: string;
  sourceA: string;
  valueA: string;
  sourceB: string;
  valueB: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  explanation: string;
}

export interface InvestigationPlanStep {
  stepNumber: number;
  title: string;
  toolName: string | null;
  status: 'COMPLETED' | 'SKIPPED' | 'PENDING';
  summary: string;
}

export interface ToolCallTrace {
  id: string;
  toolName:
    | 'getOfferTerms'
    | 'getBillEvidence'
    | 'searchPastCases'
    | 'compareEvidence'
    | 'reevaluateDecision';
  arguments: Record<string, unknown>;
  resultSummary: string;
  timestamp: string;
  durationMs: number;
}

export interface InvestigationResult {
  runId: string;
  version: number;
  executedAt: string;
  model: string;
  trigger: 'INITIAL' | 'REEVALUATION';
  triggeredByEvidenceId?: string | null;
  complaintSummary: string;
  investigationPlan: InvestigationPlanStep[];
  toolTraces: ToolCallTrace[];
  stepAuditTrail?: StepAuditRecord[];
  deterministicValidation?: DeterministicValidationReport;
  structuredDecision?: StructuredDecision;
  decision: DecisionType;
  confidence: number; // 0-100
  confidenceRationale: string;
  checks: ValidationCheckItem[];
  reasoningSummary: string;
  stepByStepReasoning: string[];
  citations: EvidenceCitation[];
  missingEvidence: string[];
  conflictingRecords: ConflictRecord[];
  recommendedAction: string;
  humanApprovalRequired: boolean;
  changeExplanation?: {
    previousDecision: DecisionType;
    newDecision: DecisionType;
    previousConfidence: number;
    newConfidence: number;
    decisionChanged: boolean;
    evidenceAddedTitle: string;
    whatChanged: string;
    resolvedConflicts: string[];
    newlyDetectedIssues: string[];
    updatedFactors: string[];
    ruleDeltas?: RuleDelta[];
  } | null;
}

export interface HumanActionRecord {
  actionId: string;
  type: 'APPROVE' | 'OVERRIDE' | 'REQUEST_REVIEW';
  reviewerName: string;
  reviewerRole: string;
  timestamp: string;
  decisionRecorded: DecisionType;
  notes: string;
  previousCaseStatus: CaseStatus;
  newCaseStatus: CaseStatus;
}

export interface DisputeCase {
  caseId: string;
  title: string;
  customerId: string;
  customerName: string;
  customerClaimAmount: number;
  currency: string;
  merchantId: string;
  merchantName: string;
  offerId: string;
  billId: string;
  issueType:
    | 'MIN_SPEND_DISPUTE'
    | 'MISSING_RECEIPT'
    | 'TIMESTAMP_CONFLICT'
    | 'OFFER_REFUSAL'
    | 'EXCLUSION_DISPUTE'
    | 'EXPIRY_GRACE'
    | 'DUPLICATE_REDEMPTION'
    | 'ORDER_TYPE_DISPUTE'
    | 'WEEKEND_DATE_CONFLICT';
  priority: PriorityLevel;
  status: CaseStatus;
  createdAt: string;
  updatedAt: string;
  customerComplaint: string;
  merchantStatement: string;
  attachedEvidence: NewEvidenceItem[];
  currentDecision: DecisionType | null;
  currentConfidence: number | null;
  latestInvestigation: InvestigationResult | null;
  investigationHistory: InvestigationResult[];
  humanActions: HumanActionRecord[];
  guardrailNote: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  caseId: string | null;
  actor: 'AGENT' | 'TOOL' | 'HUMAN' | 'SYSTEM';
  action:
    | 'INVESTIGATION_STARTED'
    | 'TOOL_CALLED'
    | 'EVIDENCE_ATTACHED'
    | 'RECOMMENDATION_GENERATED'
    | 'REEVALUATION_STARTED'
    | 'DECISION_REVISED'
    | 'HUMAN_APPROVED'
    | 'HUMAN_OVERRIDDEN'
    | 'REVIEW_REQUESTED'
    | 'ERROR';
  summary: string;
  metadata?: Record<string, unknown>;
}

export interface DashboardResponse {
  summary: {
    totalDisputes: number;
    investigated: number;
    uninvestigated: number;
    reEvaluatedCount: number;
    pendingReviews: number;
    awaitingApproval: number;
    escalatedForReview: number;
    needsHumanReview: number;
    resolved: number;
    approvedRecommendations: number;
    rejectedRecommendations: number;
    humanOverridden: number;
    notEligibleCount: number;
    totalClaimValue: number;
    currency: string;
  };
  decisionBreakdown: Record<DecisionType | 'UNINVESTIGATED', number>;
  priorityQueue: DisputeCase[];
  recentAuditLogs: AuditLogEntry[];
  guardrails: {
    automatedPayoutsDisabled: boolean;
    automatedCustomerMessagingDisabled: boolean;
    automatedMerchantCommsDisabled: boolean;
    humanApprovalRequired: boolean;
  };
}
