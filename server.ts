import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  CaseStatus,
  DashboardResponse,
  DecisionType,
  HumanActionRecord,
  NewEvidenceItem,
} from './shared/types.js';
import { getGeminiConfigSummary } from './server/gemini.js';
import { orchestrateInvestigation } from './server/orchestrator.js';
import { TOOL_SCHEMAS, STRUCTURED_DECISION_SCHEMA } from './server/toolSchemas.js';
import {
  addCustomEvidence,
  appendAuditLog,
  getAllAvailableEvidence,
  getAuditLogs,
  getBills,
  getCaseById,
  getCases,
  getEvidenceById,
  getOffers,
  getPastCases,
  updateCase,
} from './server/store.js';
import {
  compareEvidence,
  getBillEvidence,
  getOfferTerms,
  searchPastCases,
} from './server/tools.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 3000);

const VALID_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const VALID_DECISIONS: DecisionType[] = [
  'ELIGIBLE',
  'NOT_ELIGIBLE',
  'NEEDS_HUMAN_REVIEW',
  'INSUFFICIENT_EVIDENCE',
];
const VALID_SOURCE_TYPES: NewEvidenceItem['sourceType'][] = [
  'POS_VOID_SLIP',
  'POS_SETTLEMENT',
  'BANK_SETTLEMENT',
  'ITEMIZED_RECEIPT',
  'MERCHANT_MEMO',
  'APP_TELEMETRY',
  'KITCHEN_LOG',
  'CUSTOMER_STATEMENT',
  'TABLE_RESERVATION',
];
const VALID_SUBMITTERS: NewEvidenceItem['submittedBy'][] = [
  'Customer',
  'Merchant',
  'Payment Processor',
  'Operations',
];
const VALID_RELIABILITY: NewEvidenceItem['reliability'][] = ['HIGH', 'MEDIUM', 'LOW'];

function cleanText(value: unknown, maxLen = 1000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function getParamId(req: Request, name = 'id'): string | null {
  const raw = req.params[name];
  const str = Array.isArray(raw) ? raw[0] : raw;
  if (!str || !VALID_ID_RE.test(str)) return null;
  return str;
}

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Basic security headers safe inside iframe previews
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Health-check endpoint (Cloud Run compatible, no secrets exposed)
  app.get('/api/health', (_req: Request, res: Response) => {
    const aiConfig = getGeminiConfigSummary();
    res.json({
      status: 'ok',
      service: 'fairdeal-ai',
      environment: IS_PROD ? 'production' : 'development',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      ...aiConfig,
      humanApprovalEnforced: true,
    });
  });

  // Tool input/output JSON schema registry
  app.get('/api/tools/schemas', (_req: Request, res: Response) => {
    res.json({
      tools: TOOL_SCHEMAS,
      structuredDecisionSchema: STRUCTURED_DECISION_SCHEMA,
    });
  });

  // GET /api/dashboard
  app.get('/api/dashboard', (_req: Request, res: Response) => {
    const cases = getCases();
    const auditLogs = getAuditLogs();

    const breakdown: Record<DecisionType | 'UNINVESTIGATED', number> = {
      ELIGIBLE: 0,
      NOT_ELIGIBLE: 0,
      NEEDS_HUMAN_REVIEW: 0,
      INSUFFICIENT_EVIDENCE: 0,
      UNINVESTIGATED: 0,
    };

    let awaitingApproval = 0;
    let escalatedForReview = 0;
    let needsHumanReview = 0;
    let pendingReviews = 0;
    let resolved = 0;
    let investigated = 0;
    let uninvestigated = 0;
    let totalClaimValue = 0;
    let reEvaluatedCount = 0;
    let approvedRecommendations = 0;
    let humanOverridden = 0;
    let notEligibleCount = 0;

    for (const c of cases) {
      totalClaimValue += c.customerClaimAmount;

      if (c.currentDecision) {
        breakdown[c.currentDecision] += 1;
        if (c.currentDecision === 'NOT_ELIGIBLE') {
          notEligibleCount += 1;
        }
      } else {
        breakdown.UNINVESTIGATED += 1;
      }

      if (c.investigationHistory.length > 0) {
        investigated += 1;
      } else {
        uninvestigated += 1;
      }
      if (c.investigationHistory.length > 1) {
        reEvaluatedCount += 1;
      }

      const isResolved = c.status === 'RESOLVED';
      if (isResolved) {
        resolved += 1;
        // humanActions are prepended newest-first; evaluate the latest resolution decision.
        const latestResolution = c.humanActions.find(
          (a) => a.type === 'APPROVE' || a.type === 'OVERRIDE'
        );
        if (latestResolution?.type === 'APPROVE') {
          approvedRecommendations += 1;
        } else if (latestResolution?.type === 'OVERRIDE') {
          humanOverridden += 1;
        }
      } else {
        const isAwaiting = c.status === 'AWAITING_APPROVAL';
        const isEscalated = c.status === 'HUMAN_REVIEW_REQUESTED';
        const requiresReview = isEscalated || c.currentDecision === 'NEEDS_HUMAN_REVIEW';

        if (isAwaiting) awaitingApproval += 1;
        if (isEscalated) escalatedForReview += 1;
        if (requiresReview) needsHumanReview += 1;
        if (isAwaiting || requiresReview) pendingReviews += 1;
      }
    }

    const rejectedRecommendations = humanOverridden;

    const priorityRank = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };
    const priorityQueue = [...cases]
      .filter((c) => c.status !== 'RESOLVED')
      .sort((a, b) => priorityRank[b.priority] - priorityRank[a.priority])
      .slice(0, 6);

    const payload: DashboardResponse = {
      summary: {
        totalDisputes: cases.length,
        investigated,
        uninvestigated,
        reEvaluatedCount,
        pendingReviews,
        awaitingApproval,
        escalatedForReview,
        needsHumanReview,
        resolved,
        approvedRecommendations,
        rejectedRecommendations,
        humanOverridden,
        notEligibleCount,
        totalClaimValue,
        currency: 'PKR',
      },
      decisionBreakdown: breakdown,
      priorityQueue,
      recentAuditLogs: auditLogs.slice(0, 10),
      guardrails: {
        automatedPayoutsDisabled: true,
        automatedCustomerMessagingDisabled: true,
        automatedMerchantCommsDisabled: true,
        humanApprovalRequired: true,
      },
    };

    res.json(payload);
  });

  // GET /api/cases
  app.get('/api/cases', (req: Request, res: Response) => {
    const q = cleanText(req.query.q, 120).toLowerCase();
    const statusFilter = cleanText(req.query.status, 40);
    const decisionFilter = cleanText(req.query.decision, 40);
    const priorityFilter = cleanText(req.query.priority, 20);
    const issueFilter = cleanText(req.query.issueType, 40);

    let list = getCases();

    if (q) {
      list = list.filter(
        (c) =>
          c.caseId.toLowerCase().includes(q) ||
          c.title.toLowerCase().includes(q) ||
          c.merchantName.toLowerCase().includes(q) ||
          c.customerName.toLowerCase().includes(q) ||
          c.offerId.toLowerCase().includes(q) ||
          c.billId.toLowerCase().includes(q)
      );
    }

    if (statusFilter && statusFilter !== 'ALL') {
      list = list.filter((c) => c.status === statusFilter);
    }

    if (decisionFilter && decisionFilter !== 'ALL') {
      if (decisionFilter === 'UNINVESTIGATED') {
        list = list.filter((c) => c.currentDecision === null);
      } else {
        list = list.filter((c) => c.currentDecision === decisionFilter);
      }
    }

    if (priorityFilter && priorityFilter !== 'ALL') {
      list = list.filter((c) => c.priority === priorityFilter);
    }

    if (issueFilter && issueFilter !== 'ALL') {
      list = list.filter((c) => c.issueType === issueFilter);
    }

    res.json({ cases: list, total: list.length });
  });

  // GET /api/cases/:id
  app.get('/api/cases/:id', (req: Request, res: Response) => {
    const id = getParamId(req);
    if (!id) {
      res.status(400).json({ error: 'Invalid case ID format.' });
      return;
    }

    const disputeCase = getCaseById(id);
    if (!disputeCase) {
      res.status(404).json({ error: `Case ${id} not found.` });
      return;
    }

    const offerResult = getOfferTerms(disputeCase.offerId);
    const billResult = getBillEvidence(disputeCase.billId);
    const pastResult = searchPastCases(disputeCase.merchantId, disputeCase.issueType);
    const comparison = compareEvidence({
      offer: offerResult.offer,
      bill: billResult.bill,
      pastCases: pastResult.matches,
      supplementalEvidence: disputeCase.attachedEvidence,
    });

    const availableEvidence = getAllAvailableEvidence().filter(
      (ev) => !disputeCase.attachedEvidence.some((attached) => attached.evidenceId === ev.evidenceId)
    );
    const suggestedEvidence = availableEvidence.filter(
      (ev) => ev.suggestedCaseId === disputeCase.caseId || ev.merchantId === disputeCase.merchantId
    );
    const otherEvidence = availableEvidence.filter(
      (ev) => ev.suggestedCaseId !== disputeCase.caseId && ev.merchantId !== disputeCase.merchantId
    );

    res.json({
      disputeCase,
      offer: offerResult.offer,
      bill: billResult.bill,
      pastCases: pastResult.matches,
      comparison,
      availableEvidence: [...suggestedEvidence, ...otherEvidence],
      auditLogs: getAuditLogs(disputeCase.caseId),
    });
  });

  // POST /api/cases/:id/investigate
  app.post('/api/cases/:id/investigate', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = getParamId(req);
      if (!id) {
        res.status(400).json({ error: 'Invalid case ID format.' });
        return;
      }

      const disputeCase = getCaseById(id);
      if (!disputeCase) {
        res.status(404).json({ error: `Case ${id} not found.` });
        return;
      }

      const previousStatus = disputeCase.status;
      disputeCase.status = 'INVESTIGATING';
      updateCase(disputeCase);

      try {
        const result = await orchestrateInvestigation({
          caseId: id,
          trigger: 'INITIAL',
        });

        disputeCase.latestInvestigation = result;
        disputeCase.investigationHistory = [...disputeCase.investigationHistory, result];
        disputeCase.currentDecision = result.decision;
        disputeCase.currentConfidence = result.confidence;
        disputeCase.status =
          result.decision === 'NEEDS_HUMAN_REVIEW'
            ? 'HUMAN_REVIEW_REQUESTED'
            : 'AWAITING_APPROVAL';

        updateCase(disputeCase);
        res.json({
          disputeCase,
          investigation: result,
          structuredDecision: result.structuredDecision,
          stepAuditTrail: result.stepAuditTrail,
          deterministicValidation: result.deterministicValidation,
          auditLogs: getAuditLogs(id),
        });
      } catch (err) {
        disputeCase.status = previousStatus;
        updateCase(disputeCase);
        appendAuditLog({
          caseId: id,
          actor: 'SYSTEM',
          action: 'ERROR',
          summary: `Investigation failed for ${id}: ${
            err instanceof Error ? err.message : 'Unknown error'
          }`,
        });
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  // POST /api/cases/:id/evidence
  app.post('/api/cases/:id/evidence', (req: Request, res: Response) => {
    const id = getParamId(req);
    if (!id) {
      res.status(400).json({ error: 'Invalid case ID format.' });
      return;
    }

    const disputeCase = getCaseById(id);
    if (!disputeCase) {
      res.status(404).json({ error: `Case ${id} not found.` });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Request body must be a JSON object.' });
      return;
    }

    let evidenceItem: NewEvidenceItem | null = null;

    if (typeof body.evidenceId === 'string' && body.evidenceId.trim() !== '') {
      const requestedId = body.evidenceId.trim();
      if (!VALID_ID_RE.test(requestedId)) {
        res.status(400).json({ error: 'Invalid evidenceId format.' });
        return;
      }
      const existing = getEvidenceById(requestedId);
      if (!existing) {
        res.status(404).json({ error: `Evidence ${requestedId} not found.` });
        return;
      }
      evidenceItem = existing;
    } else if (body.customEvidence && typeof body.customEvidence === 'object') {
      const raw = body.customEvidence as Record<string, unknown>;
      const title = cleanText(raw.title, 160);
      const summary = cleanText(raw.summary, 1000);
      const contradictsOrClarifies = cleanText(raw.contradictsOrClarifies, 500);
      const sourceType = cleanText(raw.sourceType, 40) as NewEvidenceItem['sourceType'];
      const submittedBy = cleanText(raw.submittedBy, 40) as NewEvidenceItem['submittedBy'];
      const reliability = cleanText(raw.reliability, 16) as NewEvidenceItem['reliability'];

      if (!title || !summary) {
        res.status(400).json({ error: 'Custom evidence requires both title and summary.' });
        return;
      }
      if (!VALID_SOURCE_TYPES.includes(sourceType)) {
        res.status(400).json({ error: 'Invalid evidence sourceType.' });
        return;
      }
      if (!VALID_SUBMITTERS.includes(submittedBy)) {
        res.status(400).json({ error: 'Invalid submittedBy role.' });
        return;
      }
      if (!VALID_RELIABILITY.includes(reliability)) {
        res.status(400).json({ error: 'Invalid reliability rating.' });
        return;
      }

      const verifiedFields: Record<string, string | number | boolean | null> = {};
      if (raw.verifiedFields && typeof raw.verifiedFields === 'object') {
        for (const [key, val] of Object.entries(raw.verifiedFields as Record<string, unknown>).slice(0, 12)) {
          const cleanKey = cleanText(key, 60);
          if (!cleanKey) continue;
          if (
            typeof val === 'string' ||
            typeof val === 'number' ||
            typeof val === 'boolean' ||
            val === null
          ) {
            verifiedFields[cleanKey] = typeof val === 'string' ? val.slice(0, 240) : val;
          }
        }
      }

      evidenceItem = addCustomEvidence({
        evidenceId: `NEV-USR-${Date.now().toString().slice(-6)}`,
        suggestedCaseId: disputeCase.caseId,
        merchantId: disputeCase.merchantId,
        sourceType,
        title,
        submittedBy,
        submittedAt: new Date().toISOString(),
        reliability,
        summary,
        verifiedFields,
        contradictsOrClarifies:
          contradictsOrClarifies || 'Supplemental evidence submitted for fresh re-evaluation.',
      });
    } else {
      res.status(400).json({
        error: 'Provide either evidenceId from newEvidence.json or customEvidence payload.',
      });
      return;
    }

    if (disputeCase.attachedEvidence.some((e) => e.evidenceId === evidenceItem!.evidenceId)) {
      res.status(409).json({
        error: `Evidence ${evidenceItem.evidenceId} is already attached to ${id}.`,
      });
      return;
    }

    disputeCase.attachedEvidence = [...disputeCase.attachedEvidence, evidenceItem];
    updateCase(disputeCase);

    appendAuditLog({
      caseId: id,
      actor: 'HUMAN',
      action: 'EVIDENCE_ATTACHED',
      summary: `Attached ${evidenceItem.evidenceId} (${evidenceItem.title}) submitted by ${evidenceItem.submittedBy}.`,
      metadata: {
        evidenceId: evidenceItem.evidenceId,
        sourceType: evidenceItem.sourceType,
        reliability: evidenceItem.reliability,
      },
    });

    const offer = getOfferTerms(disputeCase.offerId).offer;
    const bill = getBillEvidence(disputeCase.billId).bill;
    const pastCases = searchPastCases(disputeCase.merchantId, disputeCase.issueType).matches;
    const comparison = compareEvidence({
      offer,
      bill,
      pastCases,
      supplementalEvidence: disputeCase.attachedEvidence,
    });

    res.status(201).json({
      disputeCase,
      attachedEvidence: evidenceItem,
      comparison,
      auditLogs: getAuditLogs(id),
    });
  });

  // POST /api/cases/:id/reevaluate
  app.post('/api/cases/:id/reevaluate', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = getParamId(req);
      if (!id) {
        res.status(400).json({ error: 'Invalid case ID format.' });
        return;
      }

      const disputeCase = getCaseById(id);
      if (!disputeCase) {
        res.status(404).json({ error: `Case ${id} not found.` });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const newEvidenceId =
        typeof body.newEvidenceId === 'string' && body.newEvidenceId.trim()
          ? body.newEvidenceId.trim()
          : disputeCase.attachedEvidence[disputeCase.attachedEvidence.length - 1]?.evidenceId;

      if (newEvidenceId && !VALID_ID_RE.test(newEvidenceId)) {
        res.status(400).json({ error: 'Invalid newEvidenceId format.' });
        return;
      }

      // If caller supplies an unattached evidence ID, attach it automatically before re-evaluating
      if (newEvidenceId && !disputeCase.attachedEvidence.some((e) => e.evidenceId === newEvidenceId)) {
        const candidate = getEvidenceById(newEvidenceId);
        if (!candidate) {
          res.status(404).json({ error: `Evidence ${newEvidenceId} not found.` });
          return;
        }
        disputeCase.attachedEvidence = [...disputeCase.attachedEvidence, candidate];
        updateCase(disputeCase);
        appendAuditLog({
          caseId: id,
          actor: 'HUMAN',
          action: 'EVIDENCE_ATTACHED',
          summary: `Attached ${candidate.evidenceId} (${candidate.title}) as part of re-evaluation request.`,
          metadata: { evidenceId: candidate.evidenceId, sourceType: candidate.sourceType },
        });
      }

      const previousStatus = disputeCase.status;
      disputeCase.status = 'INVESTIGATING';
      updateCase(disputeCase);

      try {
        const result = await orchestrateInvestigation({
          caseId: id,
          trigger: 'REEVALUATION',
          newEvidenceId,
        });

        disputeCase.latestInvestigation = result;
        disputeCase.investigationHistory = [...disputeCase.investigationHistory, result];
        disputeCase.currentDecision = result.decision;
        disputeCase.currentConfidence = result.confidence;
        disputeCase.status =
          result.decision === 'NEEDS_HUMAN_REVIEW'
            ? 'HUMAN_REVIEW_REQUESTED'
            : 'AWAITING_APPROVAL';

        updateCase(disputeCase);
        res.json({
          disputeCase,
          investigation: result,
          structuredDecision: result.structuredDecision,
          stepAuditTrail: result.stepAuditTrail,
          deterministicValidation: result.deterministicValidation,
          previousInvestigation:
            disputeCase.investigationHistory.length > 1
              ? disputeCase.investigationHistory[disputeCase.investigationHistory.length - 2]
              : null,
          auditLogs: getAuditLogs(id),
        });
      } catch (err) {
        disputeCase.status = previousStatus;
        updateCase(disputeCase);
        appendAuditLog({
          caseId: id,
          actor: 'SYSTEM',
          action: 'ERROR',
          summary: `Re-evaluation failed for ${id}: ${
            err instanceof Error ? err.message : 'Unknown error'
          }`,
        });
        throw err;
      }
    } catch (err) {
      next(err);
    }
  });

  // POST /api/cases/:id/approve
  app.post('/api/cases/:id/approve', (req: Request, res: Response) => {
    const id = getParamId(req);
    if (!id) {
      res.status(400).json({ error: 'Invalid case ID format.' });
      return;
    }

    const disputeCase = getCaseById(id);
    if (!disputeCase) {
      res.status(404).json({ error: `Case ${id} not found.` });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const reviewerName = cleanText(body.reviewerName, 100);
    const reviewerRole = cleanText(body.reviewerRole, 80) || 'Trust Reviewer';
    const notes = cleanText(body.notes, 1000);
    const decisionOverride = cleanText(body.decision, 40) as DecisionType;

    if (!reviewerName) {
      res.status(400).json({ error: 'Explicit reviewerName is required for human approval.' });
      return;
    }
    if (decisionOverride && !VALID_DECISIONS.includes(decisionOverride)) {
      res.status(400).json({
        error: `Invalid decision value "${decisionOverride}". Expected one of: ${VALID_DECISIONS.join(', ')}.`,
      });
      return;
    }
    if (!disputeCase.currentDecision && !decisionOverride) {
      res.status(400).json({
        error: 'Run an investigation first or provide an explicit valid decision.',
      });
      return;
    }

    const finalDecision: DecisionType = decisionOverride || disputeCase.currentDecision!;
    const isOverride =
      Boolean(disputeCase.currentDecision) && finalDecision !== disputeCase.currentDecision;

    if (isOverride && !notes) {
      res.status(400).json({
        error: 'A written rationale note is required when overriding the AI recommendation.',
      });
      return;
    }

    const previousCaseStatus: CaseStatus = disputeCase.status;
    const actionRecord: HumanActionRecord = {
      actionId: `ACT-${Date.now()}`,
      type: isOverride ? 'OVERRIDE' : 'APPROVE',
      reviewerName,
      reviewerRole,
      timestamp: new Date().toISOString(),
      decisionRecorded: finalDecision,
      notes:
        notes ||
        `Human reviewer explicitly approved FairDeal AI recommendation (${finalDecision}). No automated payout or messaging performed.`,
      previousCaseStatus,
      newCaseStatus: 'RESOLVED',
    };

    disputeCase.currentDecision = finalDecision;
    disputeCase.status = 'RESOLVED';
    disputeCase.humanActions = [actionRecord, ...disputeCase.humanActions];
    updateCase(disputeCase);

    appendAuditLog({
      caseId: id,
      actor: 'HUMAN',
      action: isOverride ? 'HUMAN_OVERRIDDEN' : 'HUMAN_APPROVED',
      summary: isOverride
        ? `${reviewerName} (${reviewerRole}) overrode decision to ${finalDecision} on ${id}.`
        : `${reviewerName} (${reviewerRole}) explicitly approved ${finalDecision} on ${id}.`,
      metadata: {
        actionId: actionRecord.actionId,
        decisionRecorded: finalDecision,
        override: isOverride,
        automatedTransferExecuted: false,
        automatedMessageSent: false,
      },
    });

    res.json({
      disputeCase,
      action: actionRecord,
      notice:
        'Decision recorded locally. No funds were transferred and no customer or merchant communications were sent.',
      auditLogs: getAuditLogs(id),
    });
  });

  // POST /api/cases/:id/request-review
  app.post('/api/cases/:id/request-review', (req: Request, res: Response) => {
    const id = getParamId(req);
    if (!id) {
      res.status(400).json({ error: 'Invalid case ID format.' });
      return;
    }

    const disputeCase = getCaseById(id);
    if (!disputeCase) {
      res.status(404).json({ error: `Case ${id} not found.` });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const reviewerName = cleanText(body.reviewerName, 100) || 'Queue Reviewer';
    const reviewerRole = cleanText(body.reviewerRole, 80) || 'Trust Analyst';
    const reason = cleanText(body.reason, 1000);

    if (!reason) {
      res.status(400).json({ error: 'Provide a reason when escalating for human review.' });
      return;
    }

    const previousCaseStatus: CaseStatus = disputeCase.status;
    const actionRecord: HumanActionRecord = {
      actionId: `ACT-ESC-${Date.now()}`,
      type: 'REQUEST_REVIEW',
      reviewerName,
      reviewerRole,
      timestamp: new Date().toISOString(),
      decisionRecorded: disputeCase.currentDecision ?? 'NEEDS_HUMAN_REVIEW',
      notes: reason,
      previousCaseStatus,
      newCaseStatus: 'HUMAN_REVIEW_REQUESTED',
    };

    disputeCase.status = 'HUMAN_REVIEW_REQUESTED';
    if (!disputeCase.currentDecision) {
      disputeCase.currentDecision = 'NEEDS_HUMAN_REVIEW';
    }
    disputeCase.humanActions = [actionRecord, ...disputeCase.humanActions];
    updateCase(disputeCase);

    appendAuditLog({
      caseId: id,
      actor: 'HUMAN',
      action: 'REVIEW_REQUESTED',
      summary: `${reviewerName} escalated ${id} for secondary human review: ${reason}`,
      metadata: {
        actionId: actionRecord.actionId,
        previousStatus: previousCaseStatus,
      },
    });

    res.json({
      disputeCase,
      action: actionRecord,
      auditLogs: getAuditLogs(id),
    });
  });

  // GET /api/audit
  app.get('/api/audit', (req: Request, res: Response) => {
    const caseId = cleanText(req.query.caseId, 64);
    const actor = cleanText(req.query.actor, 20);
    const action = cleanText(req.query.action, 40);

    if (caseId && !VALID_ID_RE.test(caseId)) {
      res.status(400).json({ error: 'Invalid caseId query parameter.' });
      return;
    }

    let logs = getAuditLogs(caseId || undefined);
    if (actor && actor !== 'ALL') {
      logs = logs.filter((l) => l.actor === actor);
    }
    if (action && action !== 'ALL') {
      logs = logs.filter((l) => l.action === action);
    }

    res.json({ auditLogs: logs, total: logs.length });
  });

  // GET /api/evidence
  app.get('/api/evidence', (_req: Request, res: Response) => {
    res.json({
      offers: getOffers(),
      bills: getBills(),
      pastCases: getPastCases(),
      newEvidence: getAllAvailableEvidence(),
    });
  });

  // 404 handler for unknown API routes
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // Error handler (never exposes stack traces)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const statusRaw = (err as { statusCode?: number; status?: number })?.statusCode ??
      (err as { statusCode?: number; status?: number })?.status;
    const status =
      typeof statusRaw === 'number' && statusRaw >= 400 && statusRaw < 600 ? statusRaw : 500;
    const message =
      err instanceof Error ? err.message : 'An unexpected server error occurred.';
    console.error('[FairDeal API Error]', status, message);
    res.status(status).json({ error: message });
  });

  if (IS_PROD) {
    // In production (dist/server.js), __dirname is dist/
    const distDir = fs.existsSync(path.resolve(__dirname, 'index.html'))
      ? __dirname
      : path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (indexFile.startsWith(distDir + path.sep) && fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    const aiConfig = getGeminiConfigSummary();
    console.log(
      `FairDeal AI server listening on port ${PORT} (${IS_PROD ? 'production' : 'development'}, ai=${aiConfig.mode}, auth=${aiConfig.auth})`
    );
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}; closing FairDeal AI server gracefully.`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

createApp().catch((err) => {
  console.error('Failed to start FairDeal AI server:', err);
  process.exit(1);
});
