import type {
  BillRecord,
  DeterministicValidationReport,
  DisputeCase,
  EvidenceComparisonResult,
  NewEvidenceItem,
  OfferRecord,
  PastCaseRecord,
  RuleDelta,
} from '../shared/types.js';
import { computeRuleDeltas, evaluateDeterministicRules } from './rules.js';
import {
  getBills,
  getCaseById,
  getEvidenceById,
  getOffers,
  getPastCases,
} from './store.js';
import { TOOL_SCHEMAS, validateAgainstSchema } from './toolSchemas.js';

function assertValid(
  toolName: keyof typeof TOOL_SCHEMAS,
  direction: 'input' | 'output',
  payload: unknown
): void {
  const schema =
    direction === 'input'
      ? TOOL_SCHEMAS[toolName].inputSchema
      : TOOL_SCHEMAS[toolName].outputSchema;
  const check = validateAgainstSchema(payload, schema);
  if (!check.valid) {
    throw new Error(
      `Schema validation failed for ${toolName} ${direction}: ${check.errors.join('; ')}`
    );
  }
}

/**
 * Tool 1: Offer terms lookup with structured input/output validation.
 */
export function getOfferTerms(offerId: string): {
  found: boolean;
  source: 'offers.json';
  offer: OfferRecord | null;
} {
  const input = { offerId: String(offerId || '').trim() };
  assertValid('getOfferTerms', 'input', input);

  const offer = getOffers().find((o) => o.offerId === input.offerId) ?? null;
  const output = {
    found: Boolean(offer),
    source: 'offers.json' as const,
    offer,
  };
  assertValid('getOfferTerms', 'output', output);
  return output;
}

/**
 * Tool 2: Bill evidence retrieval with structured input/output validation.
 */
export function getBillEvidence(billId: string): {
  found: boolean;
  source: 'bills.json';
  bill: BillRecord | null;
} {
  const input = { billId: String(billId || '').trim() };
  assertValid('getBillEvidence', 'input', input);

  const bill = getBills().find((b) => b.billId === input.billId) ?? null;
  const output = {
    found: Boolean(bill),
    source: 'bills.json' as const,
    bill,
  };
  assertValid('getBillEvidence', 'output', output);
  return output;
}

/**
 * Tool 3: Historical case search with structured input/output validation.
 */
export function searchPastCases(
  merchantId: string,
  issueType?: string
): {
  source: 'pastCases.json';
  totalMatches: number;
  matches: PastCaseRecord[];
} {
  const input = {
    merchantId: String(merchantId || '').trim(),
    issueType: String(issueType || '').trim(),
  };
  assertValid('searchPastCases', 'input', input);

  const matches = getPastCases().filter((pc) => {
    const merchantMatch = pc.merchantId === input.merchantId;
    const issueMatch = input.issueType ? pc.issueType === input.issueType : true;
    return merchantMatch || (input.issueType !== '' && issueMatch);
  });

  matches.sort((a, b) => {
    const scoreA =
      (a.merchantId === input.merchantId ? 2 : 0) +
      (input.issueType && a.issueType === input.issueType ? 1 : 0);
    const scoreB =
      (b.merchantId === input.merchantId ? 2 : 0) +
      (input.issueType && b.issueType === input.issueType ? 1 : 0);
    return scoreB - scoreA;
  });

  const output = {
    source: 'pastCases.json' as const,
    totalMatches: matches.length,
    matches: matches.slice(0, 5),
  };
  assertValid('searchPastCases', 'output', output);
  return output;
}

export interface EvidenceRecordsInput {
  offer?: OfferRecord | null;
  bill?: BillRecord | null;
  pastCases?: PastCaseRecord[];
  supplementalEvidence?: NewEvidenceItem[];
  claimedDiscountAmount?: number | null;
}

export interface EnrichedEvidenceComparison extends EvidenceComparisonResult {
  deterministicValidation: DeterministicValidationReport;
}

/**
 * Tool 4: Evidence comparison backed directly by the 9 deterministic TypeScript business rules.
 */
export function compareEvidence(
  evidenceRecords: EvidenceRecordsInput
): EnrichedEvidenceComparison {
  const offer = evidenceRecords.offer ?? null;
  const bill = evidenceRecords.bill ?? null;
  const pastCases = evidenceRecords.pastCases ?? [];
  const supplemental = evidenceRecords.supplementalEvidence ?? [];

  const deterministicValidation = evaluateDeterministicRules({
    offer,
    bill,
    pastCases,
    supplementalEvidence: supplemental,
    claimedDiscountAmount: evidenceRecords.claimedDiscountAmount ?? null,
    allBills: getBills(),
  });

  const byKey = (rule: string) =>
    deterministicValidation.rules.find((r) => r.rule === rule)!;

  const minSpendRule = byKey('minimumTransactionValue');
  const expiryRule = byKey('offerExpiration');
  const validDaysRule = byKey('validDays');
  const exclusionsRule = byKey('excludedProducts');
  const txDateRule = byKey('transactionDate');

  const excludedItemsFound: string[] = [];
  if (offer && bill && bill.items.length > 0) {
    for (const item of bill.items) {
      if (
        offer.excludedCategories.some(
          (c) => c.toLowerCase() === item.category.toLowerCase()
        )
      ) {
        excludedItemsFound.push(`${item.name} (${item.category})`);
      }
    }
  }

  const eligibleSpendMatch = minSpendRule.actual.match(/(\d+(?:\.\d+)?)/);
  const eligibleSpendComputed = eligibleSpendMatch ? Number(eligibleSpendMatch[1]) : null;

  const output: EnrichedEvidenceComparison = {
    sourcesEvaluated: [
      ...deterministicValidation.sourcesChecked,
      ...pastCases.map((pc) => pc.caseId),
    ],
    totalRecords:
      deterministicValidation.sourcesChecked.length + pastCases.length,
    minimumSpendCheck: {
      status: minSpendRule.status,
      requiredAmount: offer?.minimumSpend ?? null,
      eligibleSpendComputed,
      grossTotal: bill?.totalPaid ?? null,
      includesTax: offer?.minimumSpendIncludesTax ?? null,
      includesServiceCharge: offer?.minimumSpendIncludesServiceCharge ?? null,
      detail: minSpendRule.detail,
    },
    expiryCheck: {
      status: expiryRule.status,
      offerValidFrom: offer?.validFrom ?? null,
      offerValidUntil: offer?.validUntil ?? null,
      transactionDate: txDateRule.actual,
      isBlackoutDate: expiryRule.detail.toLowerCase().includes('blackout'),
      detail: expiryRule.detail,
    },
    validDaysAndHoursCheck: {
      status: validDaysRule.status,
      validDays: offer?.validDays ?? [],
      validHours: offer ? `${offer.validHours.start}–${offer.validHours.end}` : null,
      transactionDay: bill?.dayOfWeek ?? null,
      transactionTime:
        bill?.transactionTimestamp.match(/T(\d{2}:\d{2})/)?.[1] ?? null,
      detail: validDaysRule.detail,
    },
    exclusionsCheck: {
      status: exclusionsRule.status,
      excludedItemsFound,
      dineInViolation: Boolean(
        offer?.dineInOnly && bill && bill.orderType !== 'DINE_IN'
      ),
      stackingViolation: Boolean(
        offer && !offer.stackableWithOtherOffers && bill?.otherVoucherApplied
      ),
      detail: exclusionsRule.detail,
    },
    consistencyCheck: {
      status:
        deterministicValidation.conflicts.length > 0
          ? 'WARNING'
          : deterministicValidation.missingEvidence.length > 0
            ? 'UNKNOWN'
            : 'PASS',
      conflicts: deterministicValidation.conflicts,
      missingEvidence: deterministicValidation.missingEvidence,
      detail:
        deterministicValidation.conflicts.length > 0
          ? `${deterministicValidation.conflicts.length} conflict(s) detected across ${deterministicValidation.sourcesChecked.length} source(s).`
          : deterministicValidation.missingEvidence.length > 0
            ? `${deterministicValidation.missingEvidence.length} missing evidence item(s).`
            : 'All sources consistent across all 9 deterministic business rules.',
    },
    precedentMatches: pastCases,
    deterministicValidation,
  };

  assertValid('compareEvidence', 'output', output);
  return output;
}

/**
 * Tool 5: Decision re-evaluation comparing deterministic validation before vs after new evidence.
 */
export function reevaluateDecision(
  caseId: string,
  newEvidenceId: string
): {
  ready: boolean;
  disputeCase: DisputeCase | null;
  newEvidence: NewEvidenceItem | null;
  previousDecision: string | null;
  previousConfidence: number | null;
  comparisonBefore: EnrichedEvidenceComparison | null;
  comparisonAfter: EnrichedEvidenceComparison | null;
  validationBefore: DeterministicValidationReport | null;
  validationAfter: DeterministicValidationReport | null;
  ruleDeltas: RuleDelta[];
} {
  const input = {
    caseId: String(caseId || '').trim(),
    newEvidenceId: String(newEvidenceId || '').trim(),
  };
  assertValid('reevaluateDecision', 'input', input);

  const disputeCase = getCaseById(input.caseId) ?? null;
  const newEvidence = getEvidenceById(input.newEvidenceId) ?? null;

  if (!disputeCase) {
    return {
      ready: false,
      disputeCase: null,
      newEvidence,
      previousDecision: null,
      previousConfidence: null,
      comparisonBefore: null,
      comparisonAfter: null,
      validationBefore: null,
      validationAfter: null,
      ruleDeltas: [],
    };
  }

  const offer = getOfferTerms(disputeCase.offerId).offer;
  const bill = getBillEvidence(disputeCase.billId).bill;
  const past = searchPastCases(disputeCase.merchantId, disputeCase.issueType).matches;

  const priorSupplemental = disputeCase.attachedEvidence.filter(
    (item) => item.evidenceId !== input.newEvidenceId
  );
  const updatedSupplemental =
    newEvidence && !priorSupplemental.some((e) => e.evidenceId === newEvidence.evidenceId)
      ? [...priorSupplemental, newEvidence]
      : disputeCase.attachedEvidence;

  const comparisonBefore = compareEvidence({
    offer,
    bill,
    pastCases: past,
    supplementalEvidence: priorSupplemental,
    claimedDiscountAmount: disputeCase.customerClaimAmount,
  });

  const comparisonAfter = compareEvidence({
    offer,
    bill,
    pastCases: past,
    supplementalEvidence: updatedSupplemental,
    claimedDiscountAmount: disputeCase.customerClaimAmount,
  });

  const ruleDeltas = computeRuleDeltas(
    comparisonBefore.deterministicValidation,
    comparisonAfter.deterministicValidation
  );

  const output = {
    ready: Boolean(newEvidence || updatedSupplemental.length > 0),
    disputeCase,
    newEvidence,
    previousDecision: disputeCase.currentDecision,
    previousConfidence: disputeCase.currentConfidence,
    comparisonBefore,
    comparisonAfter,
    validationBefore: comparisonBefore.deterministicValidation,
    validationAfter: comparisonAfter.deterministicValidation,
    ruleDeltas,
  };

  assertValid('reevaluateDecision', 'output', output);
  return output;
}
