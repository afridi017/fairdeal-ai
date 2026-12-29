import type {
  DecisionType,
  DisputeCase,
  InvestigationResult,
  RuleDelta,
  StepAuditRecord,
  StructuredDecision,
  ToolCallTrace,
} from '../shared/types.js';
import { explainInvestigationWithGemini } from './agent.js';
import { INVESTIGATION_MODEL } from './gemini.js';
import { enforceDecisionPolicy } from './rules.js';
import { appendAuditLog, getCaseById } from './store.js';
import {
  compareEvidence,
  getBillEvidence,
  getOfferTerms,
  reevaluateDecision,
  searchPastCases,
} from './tools.js';
import { STRUCTURED_DECISION_SCHEMA, validateAgainstSchema } from './toolSchemas.js';

export interface OrchestratorOptions {
  caseId: string;
  trigger: 'INITIAL' | 'REEVALUATION';
  newEvidenceId?: string;
}

/**
 * Multi-step FairDeal AI Investigation Orchestrator.
 * Strictly separates deterministic tool execution + TypeScript business rules
 * from the Gemini reasoning/explanation layer, and records a complete step audit trail.
 */
export async function orchestrateInvestigation(
  options: OrchestratorOptions
): Promise<InvestigationResult> {
  const disputeCase = getCaseById(options.caseId);
  if (!disputeCase) {
    const err = new Error(`Dispute case ${options.caseId} not found.`);
    (err as Error & { statusCode?: number }).statusCode = 404;
    throw err;
  }

  const previousInvestigation = disputeCase.latestInvestigation;
  const isReevaluation =
    options.trigger === 'REEVALUATION' && Boolean(previousInvestigation);
  const supplemental = disputeCase.attachedEvidence ?? [];

  const stepAuditTrail: StepAuditRecord[] = [];
  const toolTraces: ToolCallTrace[] = [];

  const recordStep = (
    toolName: string,
    input: Record<string, unknown>,
    result: Record<string, unknown>,
    reasonForNextStep: string,
    durationMs: number,
    traceSummary: string
  ) => {
    const timestamp = new Date().toISOString();
    const stepNumber = stepAuditTrail.length + 1;

    const stepRecord: StepAuditRecord = {
      stepNumber,
      toolName,
      input,
      result,
      timestamp,
      reasonForNextStep,
    };
    stepAuditTrail.push(stepRecord);

    if (
      toolName === 'getOfferTerms' ||
      toolName === 'getBillEvidence' ||
      toolName === 'searchPastCases' ||
      toolName === 'compareEvidence' ||
      toolName === 'reevaluateDecision'
    ) {
      toolTraces.push({
        id: `TRC-${Date.now()}-${stepNumber}`,
        toolName,
        arguments: input,
        resultSummary: traceSummary,
        timestamp,
        durationMs,
      });
    }

    appendAuditLog({
      caseId: disputeCase.caseId,
      actor: toolName.startsWith('gemini') ? 'AGENT' : 'TOOL',
      action: toolName.startsWith('gemini') ? 'RECOMMENDATION_GENERATED' : 'TOOL_CALLED',
      summary: `Step ${stepNumber} [${toolName}]: ${traceSummary}`,
      metadata: {
        stepNumber,
        toolName,
        input,
        result,
        reasonForNextStep,
        durationMs,
      },
    });
  };

  appendAuditLog({
    caseId: disputeCase.caseId,
    actor: 'AGENT',
    action: isReevaluation ? 'REEVALUATION_STARTED' : 'INVESTIGATION_STARTED',
    summary: isReevaluation
      ? `Orchestrator started fresh re-evaluation for ${disputeCase.caseId}${
          options.newEvidenceId ? ` with new evidence ${options.newEvidenceId}` : ''
        }. Preserving prior decision (${previousInvestigation?.decision}).`
      : `Orchestrator started multi-step investigation for ${disputeCase.caseId}.`,
    metadata: {
      trigger: options.trigger,
      preservedPreviousDecision: previousInvestigation?.decision ?? null,
      newEvidenceId: options.newEvidenceId ?? null,
    },
  });

  // ---------------------------------------------------------------------------
  // Optional Step 0 (Re-evaluation): preserve prior decision & compute diff baseline
  // ---------------------------------------------------------------------------
  let ruleDeltas: RuleDelta[] = [];
  let reevalSummaryContext = '';

  if (isReevaluation && options.newEvidenceId) {
    const start = Date.now();
    const reeval = reevaluateDecision(disputeCase.caseId, options.newEvidenceId);
    ruleDeltas = reeval.ruleDeltas;

    const deltaSummary =
      ruleDeltas.length > 0
        ? ruleDeltas.map((d) => `${d.label}: ${d.previousStatus} -> ${d.newStatus}`).join('; ')
        : 'No rule status changed';

    recordStep(
      'reevaluateDecision',
      { caseId: disputeCase.caseId, newEvidenceId: options.newEvidenceId },
      {
        previousDecision: reeval.previousDecision,
        previousConfidence: reeval.previousConfidence,
        newEvidenceId: reeval.newEvidence?.evidenceId ?? null,
        beforeBaseline: reeval.validationBefore?.baselineDecision ?? null,
        afterBaseline: reeval.validationAfter?.baselineDecision ?? null,
        ruleDeltas,
      },
      `New evidence ${options.newEvidenceId} attached; proceed to re-fetch authoritative offer terms and validate all 9 deterministic rules from scratch.`,
      Date.now() - start,
      `Preserved ${reeval.previousDecision}; rule deltas: ${deltaSummary}`
    );

    reevalSummaryContext = JSON.stringify(
      {
        previousDecision: previousInvestigation?.decision,
        previousConfidence: previousInvestigation?.confidence,
        previousReasoningSummary: previousInvestigation?.reasoningSummary,
        previousConflicts: previousInvestigation?.conflictingRecords ?? [],
        previousMissingEvidence: previousInvestigation?.missingEvidence ?? [],
        newEvidenceId: options.newEvidenceId,
        newEvidenceTitle: reeval.newEvidence?.title ?? '',
        beforeBaselineDecision: reeval.validationBefore?.baselineDecision,
        afterBaselineDecision: reeval.validationAfter?.baselineDecision,
        ruleDeltas,
      },
      null,
      2
    );
  }

  // ---------------------------------------------------------------------------
  // Step 1: Offer terms lookup
  // ---------------------------------------------------------------------------
  const t1 = Date.now();
  const offerRes = getOfferTerms(disputeCase.offerId);
  recordStep(
    'getOfferTerms',
    { offerId: disputeCase.offerId },
    {
      found: offerRes.found,
      offerId: offerRes.offer?.offerId ?? null,
      validFrom: offerRes.offer?.validFrom ?? null,
      validUntil: offerRes.offer?.validUntil ?? null,
      validDays: offerRes.offer?.validDays ?? [],
      minimumSpend: offerRes.offer?.minimumSpend ?? null,
      maxDiscountAmount: offerRes.offer?.maxDiscountAmount ?? null,
      blackoutDates: offerRes.offer?.blackoutDates ?? [],
      excludedCategories: offerRes.offer?.excludedCategories ?? [],
    },
    offerRes.found
      ? `Retrieved offer terms for ${disputeCase.offerId}; next retrieve the submitted bill record ${disputeCase.billId} to compare dates, spend, and items.`
      : `Offer ${disputeCase.offerId} was not found; retrieve bill record ${disputeCase.billId} and flag missing offer evidence.`,
    Date.now() - t1,
    offerRes.found
      ? `Loaded ${offerRes.offer?.offerId} (${offerRes.offer?.validDays.join('/')}, min ${offerRes.offer?.currency} ${offerRes.offer?.minimumSpend}, cap ${offerRes.offer?.maxDiscountAmount})`
      : `Offer ${disputeCase.offerId} missing`
  );

  // ---------------------------------------------------------------------------
  // Step 2: Bill evidence retrieval
  // ---------------------------------------------------------------------------
  const t2 = Date.now();
  const billRes = getBillEvidence(disputeCase.billId);
  recordStep(
    'getBillEvidence',
    { billId: disputeCase.billId },
    {
      found: billRes.found,
      billId: billRes.bill?.billId ?? null,
      transactionTimestamp: billRes.bill?.transactionTimestamp ?? null,
      dayOfWeek: billRes.bill?.dayOfWeek ?? null,
      subtotal: billRes.bill?.subtotal ?? null,
      totalPaid: billRes.bill?.totalPaid ?? null,
      orderType: billRes.bill?.orderType ?? null,
      receiptComplete: billRes.bill?.receiptComplete ?? null,
      duplicateCheckFlag: billRes.bill?.duplicateCheckFlag ?? null,
    },
    `Retrieved bill ${disputeCase.billId}; next search historical precedent cases for merchant ${disputeCase.merchantId} and issue ${disputeCase.issueType}.`,
    Date.now() - t2,
    billRes.found
      ? `Loaded ${billRes.bill?.billId} (${billRes.bill?.dayOfWeek}, subtotal ${billRes.bill?.currency} ${billRes.bill?.subtotal}, complete=${billRes.bill?.receiptComplete})`
      : `Bill ${disputeCase.billId} missing`
  );

  // ---------------------------------------------------------------------------
  // Step 3: Historical case search
  // ---------------------------------------------------------------------------
  const t3 = Date.now();
  const pastRes = searchPastCases(disputeCase.merchantId, disputeCase.issueType);
  recordStep(
    'searchPastCases',
    { merchantId: disputeCase.merchantId, issueType: disputeCase.issueType },
    {
      totalMatches: pastRes.totalMatches,
      precedents: pastRes.matches.map((m) => ({
        caseId: m.caseId,
        decision: m.decision,
        keyFactor: m.keyFactor,
      })),
    },
    `Found ${pastRes.totalMatches} precedent case(s); next execute deterministic 9-rule evidence comparison across offer, bill, and ${supplemental.length} supplemental evidence item(s).`,
    Date.now() - t3,
    `Found ${pastRes.totalMatches} precedent case(s) for ${disputeCase.merchantId}`
  );

  // ---------------------------------------------------------------------------
  // Step 4: Deterministic Evidence Comparison (9 TypeScript Business Rules)
  // ---------------------------------------------------------------------------
  const t4 = Date.now();
  const comparison = compareEvidence({
    offer: offerRes.offer,
    bill: billRes.bill,
    pastCases: pastRes.matches,
    supplementalEvidence: supplemental,
    claimedDiscountAmount: disputeCase.customerClaimAmount,
  });
  const validation = comparison.deterministicValidation;
  recordStep(
    'compareEvidence',
    {
      offerId: disputeCase.offerId,
      billId: disputeCase.billId,
      supplementalEvidenceIds: supplemental.map((e) => e.evidenceId),
      claimedDiscountAmount: disputeCase.customerClaimAmount,
    },
    {
      baselineDecision: validation.baselineDecision,
      baselineReason: validation.baselineReason,
      hasCriticalConflict: validation.hasCriticalConflict,
      hasMissingCoreEvidence: validation.hasMissingCoreEvidence,
      conflictCount: validation.conflicts.length,
      missingCount: validation.missingEvidence.length,
      rules: validation.rules.map((r) => ({
        rule: r.rule,
        status: r.status,
        actual: r.actual,
      })),
    },
    validation.hasCriticalConflict
      ? `Critical conflict detected (${validation.conflicts
          .map((c) => c.field)
          .join(', ')}); send verified facts to Gemini explanation layer while enforcing NEEDS_HUMAN_REVIEW guardrail.`
      : `Deterministic baseline is ${validation.baselineDecision}; send verified facts to Gemini reasoning & explanation layer.`,
    Date.now() - t4,
    `9 rules evaluated -> baseline=${validation.baselineDecision}, conflicts=${validation.conflicts.length}, missing=${validation.missingEvidence.length}`
  );

  // ---------------------------------------------------------------------------
  // Step 5: Gemini Reasoning & Explanation Layer (never fabricates records!)
  // ---------------------------------------------------------------------------
  const t5 = Date.now();
  const llmOutput = await explainInvestigationWithGemini({
    disputeCase,
    offer: offerRes.offer,
    bill: billRes.bill,
    pastCases: pastRes.matches,
    supplementalEvidence: supplemental,
    deterministicValidation: validation,
    isReevaluation,
    reevalSummaryContext,
  });

  // Deterministic guardrail ensures LLM CANNOT bypass critical conflicts or missing core evidence
  const policyCheck = enforceDecisionPolicy(validation, llmOutput.decision);
  const finalDecision: DecisionType = policyCheck.finalDecision;
  const finalExplanation = policyCheck.policyNote
    ? `${llmOutput.reasoningSummary} ${policyCheck.policyNote}`
    : llmOutput.reasoningSummary;

  recordStep(
    'geminiReasoningLayer',
    {
      model: INVESTIGATION_MODEL,
      baselineDecision: validation.baselineDecision,
      isReevaluation,
    },
    {
      modelSuggestedDecision: llmOutput.decision,
      finalEnforcedDecision: finalDecision,
      overriddenByPolicy: policyCheck.overriddenByPolicy,
      confidence: llmOutput.confidence,
    },
    `Final recommendation ${finalDecision} requires explicit human reviewer approval before any action is recorded.`,
    Date.now() - t5,
    policyCheck.overriddenByPolicy
      ? `Policy enforced ${finalDecision} (model suggested ${llmOutput.decision})`
      : `Explained ${finalDecision} (${llmOutput.confidence}% confidence)`
  );

  // Merge deterministic conflicts and missing evidence so nothing critical is ever dropped by the LLM
  const mergedConflictsMap = new Map<string, (typeof validation.conflicts)[number]>();
  for (const c of validation.conflicts) mergedConflictsMap.set(c.id, c);
  for (const c of llmOutput.conflictingRecords) {
    if (!mergedConflictsMap.has(c.id)) mergedConflictsMap.set(c.id, c);
  }
  const mergedConflicts = Array.from(mergedConflictsMap.values());

  const mergedMissing = Array.from(
    new Set([...validation.missingEvidence, ...llmOutput.missingEvidence])
  );

  // Build the exact required StructuredDecision JSON object & validate against schema
  const evidenceEntries: StructuredDecision['evidence'] = [];
  if (offerRes.offer) {
    evidenceEntries.push({
      sourceId: offerRes.offer.offerId,
      sourceType: 'OFFER',
      summary: `${offerRes.offer.title} (valid ${offerRes.offer.validDays.join('/')}, min ${offerRes.offer.currency} ${offerRes.offer.minimumSpend}, cap ${offerRes.offer.maxDiscountAmount})`,
    });
  }
  if (billRes.bill) {
    evidenceEntries.push({
      sourceId: billRes.bill.billId,
      sourceType: 'BILL',
      summary: `${billRes.bill.dayOfWeek} ${billRes.bill.transactionTimestamp} — subtotal ${billRes.bill.currency} ${billRes.bill.subtotal}, complete=${billRes.bill.receiptComplete}`,
    });
  }
  for (const pc of pastRes.matches.slice(0, 2)) {
    evidenceEntries.push({
      sourceId: pc.caseId,
      sourceType: 'PAST_CASE',
      summary: `${pc.decision}: ${pc.keyFactor}`,
    });
  }
  for (const ev of supplemental) {
    evidenceEntries.push({
      sourceId: ev.evidenceId,
      sourceType: ev.sourceType,
      summary: `${ev.title} (${ev.submittedBy}, ${ev.reliability} reliability)`,
    });
  }

  const structuredDecision: StructuredDecision = {
    decision: finalDecision,
    confidence: llmOutput.confidence,
    evidence: evidenceEntries,
    conflicts: mergedConflicts,
    missingEvidence: mergedMissing,
    explanation: finalExplanation,
    recommendedAction: llmOutput.recommendedAction,
    requiresHumanApproval: true,
  };

  const decisionCheck = validateAgainstSchema(
    structuredDecision,
    STRUCTURED_DECISION_SCHEMA
  );
  if (!decisionCheck.valid) {
    throw new Error(
      `StructuredDecision failed schema validation: ${decisionCheck.errors.join('; ')}`
    );
  }

  const addedEvidence = options.newEvidenceId
    ? supplemental.find((e) => e.evidenceId === options.newEvidenceId)
    : supplemental[supplemental.length - 1];

  const changeExplanation =
    isReevaluation && previousInvestigation
      ? {
          previousDecision: previousInvestigation.decision,
          newDecision: finalDecision,
          previousConfidence: previousInvestigation.confidence,
          newConfidence: llmOutput.confidence,
          decisionChanged: previousInvestigation.decision !== finalDecision,
          evidenceAddedTitle: addedEvidence
            ? `${addedEvidence.evidenceId} — ${addedEvidence.title}`
            : 'Supplemental evidence update',
          whatChanged:
            llmOutput.changeExplanation?.whatChanged ??
            `Decision moved from ${previousInvestigation.decision} (${previousInvestigation.confidence}%) to ${finalDecision} (${llmOutput.confidence}%) after evaluating new evidence.`,
          resolvedConflicts: llmOutput.changeExplanation?.resolvedConflicts ?? [],
          newlyDetectedIssues:
            llmOutput.changeExplanation?.newlyDetectedIssues?.length
              ? llmOutput.changeExplanation.newlyDetectedIssues
              : mergedConflicts.map((c) => `${c.field}: ${c.valueA} vs ${c.valueB}`),
          updatedFactors:
            llmOutput.changeExplanation?.updatedFactors?.length
              ? llmOutput.changeExplanation.updatedFactors
              : ruleDeltas.map((d) => `${d.label} (${d.previousStatus} -> ${d.newStatus})`),
          ruleDeltas,
        }
      : null;

  const version = (disputeCase.investigationHistory?.length ?? 0) + 1;
  const result: InvestigationResult = {
    runId: `INV-${disputeCase.caseId}-V${version}-${Date.now()}`,
    version,
    executedAt: new Date().toISOString(),
    model: INVESTIGATION_MODEL,
    trigger: isReevaluation ? 'REEVALUATION' : 'INITIAL',
    triggeredByEvidenceId: options.newEvidenceId ?? null,
    complaintSummary: llmOutput.complaintSummary,
    investigationPlan: stepAuditTrail.map((s) => ({
      stepNumber: s.stepNumber,
      title:
        s.toolName === 'getOfferTerms'
          ? 'Lookup offer terms'
          : s.toolName === 'getBillEvidence'
            ? 'Retrieve bill evidence'
            : s.toolName === 'searchPastCases'
              ? 'Search historical precedents'
              : s.toolName === 'compareEvidence'
                ? 'Validate 9 deterministic business rules'
                : s.toolName === 'reevaluateDecision'
                  ? 'Preserve prior decision & compute diff'
                  : 'Generate Gemini explanation & final recommendation',
      toolName: s.toolName,
      status: 'COMPLETED',
      summary: s.reasonForNextStep,
    })),
    toolTraces,
    stepAuditTrail,
    deterministicValidation: validation,
    structuredDecision,
    decision: finalDecision,
    confidence: llmOutput.confidence,
    confidenceRationale: llmOutput.confidenceRationale,
    checks: llmOutput.checks,
    reasoningSummary: finalExplanation,
    stepByStepReasoning: llmOutput.stepByStepReasoning,
    citations: llmOutput.citations,
    missingEvidence: mergedMissing,
    conflictingRecords: mergedConflicts,
    recommendedAction: llmOutput.recommendedAction,
    humanApprovalRequired: true,
    changeExplanation,
  };

  appendAuditLog({
    caseId: disputeCase.caseId,
    actor: 'AGENT',
    action: isReevaluation ? 'DECISION_REVISED' : 'RECOMMENDATION_GENERATED',
    summary:
      isReevaluation && changeExplanation
        ? `Recorded revised decision for ${disputeCase.caseId}: ${changeExplanation.previousDecision} (${changeExplanation.previousConfidence}%) -> ${finalDecision} (${llmOutput.confidence}%). Human approval required.`
        : `Generated structured decision ${finalDecision} (${llmOutput.confidence}%) for ${disputeCase.caseId}. Human approval required.`,
    metadata: {
      runId: result.runId,
      structuredDecision,
      policyOverridden: policyCheck.overriddenByPolicy,
      ruleDeltas,
    },
  });

  return result;
}
