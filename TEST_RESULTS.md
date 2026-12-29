# FairDeal AI — Functional QA Audit & Test Results

**Audit Date:** 2026-12-29  
**Environment:** Local Express + Vite dev server (`http://127.0.0.1:3000`) & direct TypeScript rules/tool execution (`npx tsx`)  
**Scope:** Backend deterministic rules (`server/rules.ts`), tool schema validation (`server/tools.ts`, `server/toolSchemas.ts`), live REST API endpoints (`server.ts`), persisted runtime state (`server/data/runtime_state.json`), and UI handler audit (`src/`).  

> Note: Every result below reflects an actually executed command or HTTP request during this audit. Failures discovered on the first pass were fixed in code and re-tested.

---

## Executive Summary

- **Total tests executed:** 29 (Category 3 scenarios, 8 additional edge-case tests, tool schema checks, 8 positive API checks, 12 negative/validation API checks, plus UI dead-handler check).
- **Critical/High issues caught & fixed during audit:** 4
  1. `TC-ADD-04` — Missing transaction date previously returned `NOT_ELIGIBLE` with `hasMissingCoreEvidence: false` instead of `INSUFFICIENT_EVIDENCE`. **Fixed in `server/rules.ts` and re-verified PASS.**
  2. `TC-ADD-05B` — Unflagged cross-bill duplicate `receiptHash` previously logged `WARNING` without a conflict record and returned `ELIGIBLE`. **Fixed in `server/rules.ts` and re-verified PASS.**
  3. `TOOL-INVALID-INPUT` — Tool schema validator allowed empty identifier strings (`""`). **Fixed `minLength: 1` enforcement in `server/toolSchemas.ts` and re-verified PASS.**
  4. `VAL-09` & `VAL-11` — `POST /api/cases/:id/approve` silently accepted invalid `decision` override strings (HTTP 200), and `GET /api/audit?caseId=bad/path` silently returned all logs (HTTP 200). **Fixed in `server.ts` to return HTTP 400 and re-verified PASS.**
- **Important policy deviation note (Official Category 3 Test):** When critical independent records directly contradict each other (customer Saturday bill vs. merchant Friday POS settlement), FairDeal AI enforces its safety guardrail and routes the case to **`NEEDS_HUMAN_REVIEW`** rather than unilaterally issuing **`NOT_ELIGIBLE`**. The rule engine explicitly explains that under the POS settlement date (`Friday 2026-12-25`), the transaction falls outside the Saturday–Sunday offer window (making it ineligible if the merchant record is confirmed authoritative), while requiring explicit human review to resolve the contradiction.

---

## Official Category 3 Test Results

| Test ID | Input | Expected Outcome | Actual Outcome | Status | Notes / Explanation |
|---|---|---|---|---|---|
| `TC-CAT3-BEFORE` | Synthetic exact prompt spec via `evaluateDeterministicRules`: `WEEKEND20` (20% off, min spend PKR 3,000, valid Sat/Sun, expiry `2027-01-31`), bill `BILL-QA-4200` (PKR 4,200, Saturday `2026-12-26 20:00 PKT`), claimed discount PKR 840. | Recommend `ELIGIBLE`, computed discount PKR 840, 0 conflicts, 0 missing evidence. | `baselineDecision: "ELIGIBLE"`, `computedDiscountAmount: 840`, `conflicts: 0`, `missingEvidence: 0`. | **PASS** | All deterministic rules passed prior to merchant settlement evidence. |
| `TC-CAT3-AFTER` | Same `WEEKEND20` / `BILL-QA-4200` case + supplemental `POS_SETTLEMENT` record `NEV-QA-POS-FRI` showing Friday `2026-12-25 20:15 PKT`. | Re-evaluate, detect contradictory dates, change recommendation, explain both records, preserve previous decision, recommend review/ineligible outcome. | `baselineDecision: "NEEDS_HUMAN_REVIEW"`, `hasCriticalConflict: true`, conflicts: `CONF-TX-DATE-MISMATCH` (`HIGH`), `CONF-VALID-DAY-CONFLICT` (`HIGH`); rule deltas: `transactionDate` (`PASS -> WARNING`), `validDays` (`PASS -> WARNING`), `conflictingTransactionRecords` (`PASS -> WARNING`). | **PASS (with policy note)** | Safety guardrail routes unresolved Saturday-vs-Friday date contradiction to `NEEDS_HUMAN_REVIEW` instead of assuming `NOT_ELIGIBLE` without human sign-off. |
| `TC-CAT3-LIVE` | Persisted end-to-end backend case `DSP-2026-109` (`OFF-BGL-009` + `BILL-9049` Saturday `2026-12-26` + attached `NEV-009` Friday `2026-12-25` POS settlement), fetched via `GET /api/cases/DSP-2026-109`. | History preserves v1 initial decision alongside v2 re-evaluation; audit trail records every step and rule delta; `requiresHumanApproval: true`. | `investigationHistory`: v1 `INITIAL` (`ELIGIBLE`, 92%, `gemini-helium`, 5 audit steps) -> v2 `REEVALUATION` (`NEEDS_HUMAN_REVIEW`, 65%, `gemini-helium`, 6 audit steps); 4 rule deltas (`transactionDate`, `offerExpiration`, `validDays`, `conflictingTransactionRecords` all `PASS -> WARNING`); 3 `HIGH` conflicts (`CONF-TX-DATE-MISMATCH`, `CONF-BLACKOUT-DATE`, `CONF-VALID-DAY-CONFLICT`); `auditLogsCount: 22`; `requiresHumanApproval: true`. | **PASS** | Dataset uses `OFF-BGL-009` (min spend PKR 2,000) and `BILL-9049` (subtotal PKR 3,200) rather than `WEEKEND20` / PKR 4,200; exact PKR 4,200 spec also verified separately in `TC-CAT3-BEFORE`/`AFTER`. |

---

## Additional Required Scenario Tests (1–8)

| Test ID | Scenario | Input | Expected Outcome | Actual Outcome | Status | Notes / Explanation |
|---|---|---|---|---|---|---|
| `TC-ADD-01` | Expired offer | `OFF-BGL-006` (valid until `2026-12-20`) + `BILL-9046` (settled `2026-12-21`). | Detect post-expiry date and flag for denial or extension review. | `baselineDecision: "NEEDS_HUMAN_REVIEW"`, `offerExpiration.status: "WARNING"`, conflict `CONF-EXPIRY-BOOKING` (`MEDIUM`: `Valid until 2026-12-20` vs `Settled on 2026-12-21`). | **PASS** | Intentionally routes to `NEEDS_HUMAN_REVIEW` rather than hard `FAIL` because `OFF-BGL-006` allows manager-approved pre-expiry reservation extensions (`NEV-005`). |
| `TC-ADD-02` | Bill below minimum spend | `OFF-BGL-001` (min spend PKR 3,000 excl. tax/service/beverages) + `BILL-9041` (food subtotal PKR 2,550 + PKR 300 Mint Lemonade). | `NOT_ELIGIBLE` with `minimumTransactionValue` failed. | `baselineDecision: "NOT_ELIGIBLE"`, `minimumTransactionValue.status: "FAIL"` (`PKR 2550 < PKR 3000`), `excludedProducts.status: "WARNING"` (`Mint Lemonade`). | **PASS** | Correctly excludes tax, service charge, and beverage from eligible spend calculation. |
| `TC-ADD-03` | Excluded item in bill | `OFF-BGL-005` (excludes Combo Platter, Beverage Bundle; non-stackable) + `BILL-9045` (Combo Platter + Beverage Bundle + `BANK-GOLD-400`). | `NOT_ELIGIBLE` with exclusions/stacking failure. | `baselineDecision: "NOT_ELIGIBLE"`, `excludedProducts.status: "FAIL"` (all items excluded + non-stackable voucher `BANK-GOLD-400`), `minimumTransactionValue.status: "FAIL"` (`PKR 0`). | **PASS** | Detected both full-category exclusion and stacking violation. |
| `TC-ADD-04` | Missing transaction date | `WEEKEND20` + synthetic `BILL-QA-NODATE` (`receiptComplete: true`, `transactionTimestamp: ""`, `dayOfWeek: ""`). | `INSUFFICIENT_EVIDENCE` with missing transaction date flagged and `validDays: "UNKNOWN"`. | **Initial run:** **FAIL** (`NOT_ELIGIBLE`, `hasMissingCoreEvidence: false`, `validDays: "FAIL"`, `missingEvidence: []`).<br>**After fix (`server/rules.ts`):** **PASS** (`INSUFFICIENT_EVIDENCE`, `hasMissingCoreEvidence: true`, `validDays: "UNKNOWN"`, missing message logged). | **PASS (fixed)** | Fixed missing-date check, `validDays` empty-day guard, and `hasMissingCoreEvidence`. |
| `TC-ADD-05A` | Duplicate bill (flagged) | `OFF-BGL-007` + `BILL-9047` (`duplicateCheckFlag: true`, `relatedBillId: "BILL-9047-A"`). | Route to `NEEDS_HUMAN_REVIEW` with duplicate hash conflict. | `baselineDecision: "NEEDS_HUMAN_REVIEW"`, `hasCriticalConflict: true`, `duplicateEvidence.status: "WARNING"`, conflict `CONF-DUPLICATE-HASH` (`HIGH`). | **PASS** | Correctly blocks payout assumption until gateway void slip (`NEV-006`) confirms prior timeout. |
| `TC-ADD-05B` | Duplicate bill (unflagged cross-bill hash) | `WEEKEND20` + synthetic `BILL-QA-DUP2` (`duplicateCheckFlag: false`, `receiptHash: "sha256:9f4a21c8e1"` matching `BILL-9041`). | Detect duplicate hash across stored bills and route to `NEEDS_HUMAN_REVIEW`. | **Initial run:** **FAIL** (`ELIGIBLE`, `hasCriticalConflict: false`, `conflicts: []`).<br>**After fix (`server/rules.ts`):** **PASS** (`NEEDS_HUMAN_REVIEW`, `hasCriticalConflict: true`, conflict `CONF-CROSS-BILL-DUPLICATE`). | **PASS (fixed)** | Added HIGH-severity conflict record when `crossBillHashDuplicate` is detected. |
| `TC-ADD-06` | Blurry / incomplete evidence | `OFF-BGL-002` + `BILL-9042` (`receiptComplete: false`, empty `items[]`). | `INSUFFICIENT_EVIDENCE` flagging missing itemized receipt. | `baselineDecision: "INSUFFICIENT_EVIDENCE"`, `hasMissingCoreEvidence: true`, missing: `"Itemized receipt showing food subtotal, taxes, and excluded items is missing."` | **PASS** | Persisted case `DSP-2026-102` also verified: progressed from `INSUFFICIENT_EVIDENCE` -> attached `NEV-001` -> `ELIGIBLE` -> human approved (`RESOLVED`). |
| `TC-ADD-07A` | Conflicting merchant & customer records (midnight) | `OFF-BGL-003` + `BILL-9043` (POS Tuesday 00:08 PKT vs. app scan Monday 23:42 PKT). | `NEEDS_HUMAN_REVIEW` with conflict recorded. | `baselineDecision: "NEEDS_HUMAN_REVIEW"`, conflict `CONF-TIMESTAMP-MIDNIGHT`. | **PASS** | Detected midnight rollover discrepancy. |
| `TC-ADD-07B` | Conflicting merchant & customer records (cash add-on vs denial) | `OFF-BGL-001` + `BILL-9041` + `NEV-003` (customer cash kitchen ticket) + `NEV-004` (merchant denial memo). | `NEEDS_HUMAN_REVIEW` with dual conflicts recorded. | `baselineDecision: "NEEDS_HUMAN_REVIEW"`, conflicts: `CONF-ADDON-SUBTOTAL`, `CONF-MERCHANT-DENIAL`. | **PASS** | Properly refuses to guess between contradicting customer and merchant records. |
| `TC-ADD-08` | Case requiring human review | `OFF-BGL-008` + `BILL-9048` (`orderType: "TAKEAWAY"` + `serviceCharge: 193`). | `NEEDS_HUMAN_REVIEW` due to contradictory dine-in/takeaway indicators. | `baselineDecision: "NEEDS_HUMAN_REVIEW"`, `hasCriticalConflict: true`, conflict `CONF-ORDER-TYPE`. | **PASS** | Routed cleanly to human review queue. |

---

## Tool Schema & Live REST API Verification

| Test ID | Endpoint / Tool | Expected Outcome | Actual Outcome | Status | Notes / Explanation |
|---|---|---|---|---|---|
| `TOOL-INVALID-01` | `getOfferTerms("")` | Throw schema validation error. | **Initial run:** **FAIL** (accepted empty string).<br>**After fix:** **PASS** (`$.offerId: expected string length >= 1`). | **PASS (fixed)** | Added `minLength` enforcement to `server/toolSchemas.ts`. |
| `TOOL-INVALID-02` | `getBillEvidence("")` | Throw schema validation error. | **After fix:** **PASS** (`$.billId: expected string length >= 1`). | **PASS (fixed)** | Enforced consistently for `offerId`, `billId`, `merchantId`, `caseId`, `newEvidenceId`. |
| `API-01` | `GET /api/health` | HTTP 200, `status: "ok"`, `humanApprovalEnforced: true`. | HTTP 200, `geminiConfigured: true`, `humanApprovalEnforced: true`. | **PASS** | — |
| `API-02` | `GET /api/tools/schemas` | HTTP 200, 5 registered tool contracts. | HTTP 200, keys: `getOfferTerms, getBillEvidence, searchPastCases, compareEvidence, reevaluateDecision`. | **PASS** | — |
| `API-03` | `GET /api/dashboard` | HTTP 200, valid summary & guardrails. | HTTP 200, `totalDisputes: 9`, `resolved: 1`, `reEvaluatedCount: 2`, `automatedPayoutsDisabled: true`. | **PASS** | — |
| `API-04` | `GET /api/cases` | HTTP 200, returns dispute array. | HTTP 200, `count: 9`. | **PASS** | — |
| `API-05` | `GET /api/cases?q=Terrace&decision=NEEDS_HUMAN_REVIEW` | HTTP 200, returns filtered case. | HTTP 200, matched `DSP-2026-109`. | **PASS** | — |
| `API-06` | `GET /api/cases/DSP-2026-109` | HTTP 200, persisted history + conflicts. | HTTP 200, `history: 2`, v1 `ELIGIBLE` -> v2 `NEEDS_HUMAN_REVIEW`. | **PASS** | Persists across server restarts via `runtime_state.json`. |
| `API-07` | `GET /api/evidence` | HTTP 200, all 4 datasets populated. | HTTP 200, `offers: 9`, `bills: 9`, `pastCases: 11`, `newEvidence: 9`. | **PASS** | — |
| `API-08` | `GET /api/audit?caseId=DSP-2026-109` | HTTP 200, case-scoped audit logs only. | HTTP 200, `entries: 22` (all scoped to `DSP-2026-109`). | **PASS** | — |
| `VAL-01` | `GET /api/cases/NON-EXISTENT-999` | HTTP 404 JSON error. | HTTP 404, `"Case NON-EXISTENT-999 not found."` | **PASS** | — |
| `VAL-02` | `GET /api/cases/bad%20id!!` | HTTP 400 JSON error. | HTTP 400, `"Invalid case ID format."` | **PASS** | — |
| `VAL-03` | `GET /api/nonexistent-route` | HTTP 404 JSON error. | HTTP 404 JSON. | **PASS** | — |
| `VAL-04` | `POST /api/cases/DSP-2026-109/evidence` (`{ evidenceId: "NEV-009" }`) | HTTP 409 duplicate rejection. | HTTP 409, `"Evidence NEV-009 is already attached to DSP-2026-109."` | **PASS** | — |
| `VAL-05` | `POST /api/cases/DSP-2026-109/evidence` (empty custom evidence) | HTTP 400 JSON error. | HTTP 400, `"Custom evidence requires both title and summary."` | **PASS** | — |
| `VAL-06` | `POST /api/cases/DSP-2026-109/evidence` (`sourceType: "INVALID_TYPE"`) | HTTP 400 JSON error. | HTTP 400, `"Invalid evidence sourceType."` | **PASS** | — |
| `VAL-07` | `POST /api/cases/DSP-2026-109/approve` (`{}`) | HTTP 400 requiring `reviewerName`. | HTTP 400, `"Explicit reviewerName is required for human approval."` | **PASS** | — |
| `VAL-08` | `POST /api/cases/DSP-2026-109/approve` (override without note) | HTTP 400 requiring rationale note. | HTTP 400, `"A written rationale note is required when overriding the AI recommendation."` | **PASS** | — |
| `VAL-09` | `POST /api/cases/DSP-2026-109/approve` (`decision: "FAKE_DECISION"`) | HTTP 400 rejecting invalid decision. | **Initial run:** **FAIL** (HTTP 200; silently fell back to current decision and resolved case).<br>**After fix (`server.ts`):** **PASS** (HTTP 400, `"Invalid decision value \"FAKE_DECISION\"..."`). | **PASS (fixed)** | Spurious test mutation from the initial run was cleanly reverted in `runtime_state.json`. |
| `VAL-10` | `POST /api/cases/DSP-2026-109/request-review` (empty reason) | HTTP 400 JSON error. | HTTP 400, `"Provide a reason when escalating for human review."` | **PASS** | — |
| `VAL-11` | `GET /api/audit?caseId=bad/path` | HTTP 400 JSON error. | **Initial run:** **FAIL** (HTTP 200; returned all 39 logs).<br>**After fix (`server.ts`):** **PASS** (HTTP 400, `"Invalid caseId query parameter."`). | **PASS (fixed)** | — |
| `VAL-12` | `POST /api/cases/DSP-2026-109/reevaluate` (`newEvidenceId: "NOPE-999"`) | HTTP 404 JSON error. | HTTP 404, `"Evidence NOPE-999 not found."` | **PASS** | — |

---

## Code Integrity & Residual Observations

- **Dead handlers / browser dialogs:** `grep` across `src/` found **0** empty `onClick={() => {}}` handlers and **0** `window.alert` / `window.open` calls.
- **No fabricated tool calls:** All tool traces in `stepAuditTrail` are recorded directly from executed server functions (`getOfferTerms`, `getBillEvidence`, `searchPastCases`, `compareEvidence`, `reevaluateDecision`, `geminiReasoningLayer`) with runtime JSON-schema validation.
- **Audit persistence:** Verified across `restart_dev_server`: `DSP-2026-109` (`HUMAN_REVIEW_REQUESTED`, `NEEDS_HUMAN_REVIEW`, 2 investigation runs, 22 audit entries) and `DSP-2026-102` (`RESOLVED`, `ELIGIBLE`, 2 investigation runs, 1 human approval) persisted cleanly in `server/data/runtime_state.json`.
- **Residual note (Gemini latency):** Live calls to `POST /api/cases/:id/investigate` and `POST /api/cases/:id/reevaluate` were verified end-to-end in prior turns (`DSP-2026-102` and `DSP-2026-109`) rather than re-triggered during this QA pass to avoid long upstream `gemini-helium` queue waits (previously observed at 45–115s in this preview environment). Deterministic rules execute in <10ms.
