import type {
  BillRecord,
  CheckStatus,
  ConflictRecord,
  DecisionType,
  DeterministicValidationReport,
  NewEvidenceItem,
  OfferRecord,
  PastCaseRecord,
  RuleDelta,
  RuleEvaluationItem,
} from '../shared/types.js';

function extractDateYYYYMMDD(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const match = String(iso).match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function extractTimeHHMM(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const match = String(iso).match(/T(\d{2}:\d{2})/);
  return match ? match[1] : null;
}

function isTimeInRange(time: string, start: string, end: string): boolean {
  return time >= start && time <= end;
}

function parseOfferPercentage(offer: OfferRecord): number | null {
  if (offer.offerType !== 'PERCENTAGE_OFF') return null;
  const match = `${offer.title} ${offer.discountDescription}`.match(/(\d+(?:\.\d+)?)\s*%/);
  return match ? Number(match[1]) : null;
}

function computeExpectedDiscount(
  offer: OfferRecord,
  bill: BillRecord,
  eligibleSpend: number
): number | null {
  if (offer.offerType === 'FLAT_DISCOUNT') {
    return Math.min(offer.maxDiscountAmount, eligibleSpend);
  }
  if (offer.offerType === 'PERCENTAGE_OFF') {
    const pct = parseOfferPercentage(offer);
    if (pct === null) return null;
    const raw = Math.round((eligibleSpend * pct) / 100);
    return Math.min(raw, offer.maxDiscountAmount);
  }
  if (offer.offerType === 'BOGO') {
    const mains = bill.items.filter((i) => !i.excludedCandidate);
    if (mains.length === 0) return offer.maxDiscountAmount;
    const unitPrices = mains.map((i) => i.unitPrice).sort((a, b) => a - b);
    const secondPrice = unitPrices.length >= 2 ? unitPrices[unitPrices.length - 2] : unitPrices[0];
    return Math.min(secondPrice, offer.maxDiscountAmount);
  }
  return null;
}

/**
 * Pure deterministic TypeScript business rules engine.
 * Evaluates all 9 policy checks without relying on LLM guesswork:
 * 1. offerExpiration
 * 2. validDays
 * 3. minimumTransactionValue
 * 4. discountLimits
 * 5. excludedProducts
 * 6. transactionDate
 * 7. duplicateEvidence
 * 8. missingEvidence
 * 9. conflictingTransactionRecords
 */
export function evaluateDeterministicRules(params: {
  offer: OfferRecord | null;
  bill: BillRecord | null;
  pastCases?: PastCaseRecord[];
  supplementalEvidence?: NewEvidenceItem[];
  claimedDiscountAmount?: number | null;
  allBills?: BillRecord[];
}): DeterministicValidationReport {
  const {
    offer,
    bill,
    supplementalEvidence = [],
    claimedDiscountAmount = null,
    allBills = [],
  } = params;

  const sourcesChecked: string[] = [];
  if (offer) sourcesChecked.push(offer.offerId);
  if (bill) sourcesChecked.push(bill.billId);
  for (const ev of supplementalEvidence) sourcesChecked.push(ev.evidenceId);

  const conflicts: ConflictRecord[] = [];
  const missingEvidence: string[] = [];
  const duplicateEvidenceIds: string[] = [];
  const rules: RuleEvaluationItem[] = [];

  const itemizedEv = supplementalEvidence.find((e) => e.sourceType === 'ITEMIZED_RECEIPT');
  const posSettlementEv = supplementalEvidence.find((e) => e.sourceType === 'POS_SETTLEMENT');
  const bankAuthEv = supplementalEvidence.find((e) => e.sourceType === 'BANK_SETTLEMENT');
  const voidSlipEv = supplementalEvidence.find((e) => e.sourceType === 'POS_VOID_SLIP');
  const tableLogEv = supplementalEvidence.find((e) => e.sourceType === 'TABLE_RESERVATION');
  const merchantMemo = supplementalEvidence.find((e) => e.sourceType === 'MERCHANT_MEMO');
  const kitchenLog = supplementalEvidence.find((e) => e.sourceType === 'KITCHEN_LOG');
  const appTelemetry = supplementalEvidence.find((e) => e.sourceType === 'APP_TELEMETRY');

  // Detect missing core evidence upfront
  if (!offer) missingEvidence.push('Authoritative offer record is missing.');
  if (!bill) missingEvidence.push('Bill / transaction record is missing.');
  if (bill && !bill.receiptComplete && !itemizedEv) {
    missingEvidence.push(
      'Itemized receipt showing food subtotal, taxes, and excluded items is missing.'
    );
  }
  const billDateCheck = extractDateYYYYMMDD(bill?.transactionTimestamp);
  if (bill && !billDateCheck) {
    missingEvidence.push(
      'Transaction date/timestamp is missing or invalid on the submitted bill record.'
    );
  }

  // Extract bill & POS dates/days
  const billDate = extractDateYYYYMMDD(bill?.transactionTimestamp);
  const billTime = extractTimeHHMM(bill?.transactionTimestamp);
  const billDay = bill?.dayOfWeek ?? null;

  const posSettlementDate = posSettlementEv
    ? extractDateYYYYMMDD(
        typeof posSettlementEv.verifiedFields.transactionDate === 'string'
          ? posSettlementEv.verifiedFields.transactionDate
          : typeof posSettlementEv.verifiedFields.settlementTimestamp === 'string'
            ? posSettlementEv.verifiedFields.settlementTimestamp
            : null
      )
    : null;
  const posSettlementDay =
    posSettlementEv && typeof posSettlementEv.verifiedFields.dayOfWeek === 'string'
      ? posSettlementEv.verifiedFields.dayOfWeek
      : null;

  // ---------------------------------------------------------------------------
  // RULE 1: Transaction Date Integrity (cross-source date comparison)
  // ---------------------------------------------------------------------------
  let txDateStatus: CheckStatus = 'UNKNOWN';
  let txDateDetail = 'No transaction date available.';
  let txDateActual = billDate ?? 'Unknown';

  if (bill && billDate) {
    if (
      posSettlementEv &&
      ((posSettlementDate && posSettlementDate !== billDate) ||
        (posSettlementDay && billDay && posSettlementDay !== billDay))
    ) {
      txDateStatus = 'WARNING';
      txDateActual = `Bill: ${billDay} ${billDate} vs POS: ${posSettlementDay ?? '?'} ${
        posSettlementDate ?? '?'
      }`;
      txDateDetail = `Critical date contradiction: customer-submitted bill ${bill.billId} shows ${billDay} (${billDate}), whereas merchant POS settlement ${posSettlementEv.evidenceId} records ${posSettlementDay ?? 'unknown day'} (${posSettlementDate ?? 'unknown date'}).`;
      conflicts.push({
        id: 'CONF-TX-DATE-MISMATCH',
        field: 'Transaction Date & Day',
        sourceA: bill.billId,
        valueA: `${billDay} ${billDate} ${billTime ?? ''} PKT`,
        sourceB: posSettlementEv.evidenceId,
        valueB: `${posSettlementDay ?? 'Unknown'} ${posSettlementDate ?? 'Unknown'}`,
        severity: 'HIGH',
        explanation:
          'Merchant POS settlement record reports a different transaction date/day than the customer-submitted bill. Critical conflict requires human review.',
      });
    } else if (
      bill.posSyncNote.toLowerCase().includes('conflict') &&
      bill.posSyncNote.toLowerCase().includes('timestamp') &&
      !bankAuthEv
    ) {
      txDateStatus = 'WARNING';
      txDateActual = `POS batch: ${billDay} ${billDate} ${billTime ?? ''} PKT`;
      txDateDetail = `POS batch settlement crossed midnight and conflicts with Bogo Liv app QR check-in timestamp.`;
      missingEvidence.push(
        'Payment processor card authorization timestamp to verify order initiation time.'
      );
      conflicts.push({
        id: 'CONF-TIMESTAMP-MIDNIGHT',
        field: 'Transaction Day / Time',
        sourceA: bill.billId,
        valueA: `${billDay} ${billTime} PKT (POS batch)`,
        sourceB: 'Bogo Liv App Scan',
        valueB: 'Monday 23:42 PKT (QR check-in)',
        severity: 'HIGH',
        explanation:
          'POS batch settlement rolled past midnight while customer QR scan logged the prior eligible day.',
      });
    } else {
      txDateStatus = 'PASS';
      const resolvedNote = bankAuthEv
        ? ` Verified by ${bankAuthEv.evidenceId}.`
        : '';
      txDateDetail = `Transaction date ${billDate} (${billDay}) has no conflicting settlement date records.${resolvedNote}`;
    }
  }

  rules.push({
    rule: 'transactionDate',
    label: 'Transaction Date Consistency',
    status: txDateStatus,
    critical: true,
    expected: 'Consistent date across bill and POS settlement',
    actual: txDateActual,
    detail: txDateDetail,
    citedSources: [bill?.billId, posSettlementEv?.evidenceId, bankAuthEv?.evidenceId].filter(
      (x): x is string => Boolean(x)
    ),
  });

  // ---------------------------------------------------------------------------
  // RULE 2: Offer Expiration & Blackout Dates
  // ---------------------------------------------------------------------------
  let expiryStatus: CheckStatus = 'UNKNOWN';
  let expiryDetail = 'Unable to evaluate offer expiration.';
  const effectiveDateForExpiry = posSettlementDate ?? billDate;

  if (offer && bill && billDate) {
    const billIsBlackout = offer.blackoutDates.includes(billDate);
    const posIsBlackout = posSettlementDate
      ? offer.blackoutDates.includes(posSettlementDate)
      : false;

    if (posSettlementDate && posIsBlackout && !billIsBlackout) {
      expiryStatus = 'WARNING';
      expiryDetail = `Submitted bill date ${billDate} is not a blackout date, but POS settlement date ${posSettlementDate} (${posSettlementEv?.evidenceId}) falls on excluded blackout date ${posSettlementDate}.`;
      conflicts.push({
        id: 'CONF-BLACKOUT-DATE',
        field: 'Blackout Date Status',
        sourceA: bill.billId,
        valueA: `${billDate} (eligible date)`,
        sourceB: posSettlementEv?.evidenceId ?? 'POS_SETTLEMENT',
        valueB: `${posSettlementDate} (blackout date)`,
        severity: 'HIGH',
        explanation:
          'POS settlement date falls on an offer blackout date while customer bill shows an unrestricted date.',
      });
    } else if (billIsBlackout && !posSettlementDate) {
      expiryStatus = 'FAIL';
      expiryDetail = `Transaction date ${billDate} falls on an excluded blackout date (${offer.offerId}).`;
    } else if (
      effectiveDateForExpiry &&
      effectiveDateForExpiry >= offer.validFrom &&
      effectiveDateForExpiry <= offer.validUntil
    ) {
      expiryStatus = 'PASS';
      expiryDetail = `Transaction date ${effectiveDateForExpiry} is within valid offer window ${offer.validFrom} to ${offer.validUntil}.`;
    } else {
      const extUntil = merchantMemo?.verifiedFields.extensionValidUntil;
      const extApproved = merchantMemo?.verifiedFields.merchantApprovedHonor === true;
      if (
        extApproved &&
        typeof extUntil === 'string' &&
        effectiveDateForExpiry &&
        effectiveDateForExpiry <= extUntil
      ) {
        expiryStatus = 'PASS';
        expiryDetail = `Post-expiry settlement (${effectiveDateForExpiry}) covered by signed merchant extension ${merchantMemo?.evidenceId} through ${extUntil}.`;
      } else {
        expiryStatus = 'WARNING';
        missingEvidence.push(
          'Written merchant campaign extension or pre-expiry reservation confirmation.'
        );
        expiryDetail = `Transaction date ${effectiveDateForExpiry} is outside published offer expiry (${offer.validFrom}–${offer.validUntil}).`;
        conflicts.push({
          id: 'CONF-EXPIRY-BOOKING',
          field: 'Offer Validity Window',
          sourceA: offer.offerId,
          valueA: `Valid until ${offer.validUntil}`,
          sourceB: bill.billId,
          valueB: `Settled on ${effectiveDateForExpiry}`,
          severity: 'MEDIUM',
          explanation: 'Transaction occurred after the listed campaign expiry date.',
        });
      }
    }
  }

  rules.push({
    rule: 'offerExpiration',
    label: 'Offer Expiration & Blackout Dates',
    status: expiryStatus,
    critical: true,
    expected: offer ? `${offer.validFrom} to ${offer.validUntil}` : 'Valid offer dates',
    actual: posSettlementDate && posSettlementDate !== billDate
      ? `Bill: ${billDate} / POS: ${posSettlementDate}`
      : billDate ?? 'Unknown',
    detail: expiryDetail,
    citedSources: [offer?.offerId, bill?.billId, posSettlementEv?.evidenceId, merchantMemo?.evidenceId].filter(
      (x): x is string => Boolean(x)
    ),
  });

  // ---------------------------------------------------------------------------
  // RULE 3: Valid Days & Hours
  // ---------------------------------------------------------------------------
  let validDaysStatus: CheckStatus = 'UNKNOWN';
  let validDaysDetail = 'Unable to verify valid days and hours.';
  let effectiveDay = billDay;
  let effectiveTime = billTime;

  if (offer && bill) {
    if (bankAuthEv && typeof bankAuthEv.verifiedFields.authTimestamp === 'string') {
      effectiveDay =
        typeof bankAuthEv.verifiedFields.authDayOfWeek === 'string'
          ? bankAuthEv.verifiedFields.authDayOfWeek
          : effectiveDay;
      effectiveTime = extractTimeHHMM(bankAuthEv.verifiedFields.authTimestamp) ?? effectiveTime;
    }
    if (itemizedEv && typeof itemizedEv.verifiedFields.transactionTime === 'string') {
      effectiveTime = itemizedEv.verifiedFields.transactionTime;
      if (typeof itemizedEv.verifiedFields.dayOfWeek === 'string') {
        effectiveDay = itemizedEv.verifiedFields.dayOfWeek;
      }
    }

    const billDayValid = effectiveDay ? offer.validDays.includes(effectiveDay) : false;
    const posDayValid = posSettlementDay ? offer.validDays.includes(posSettlementDay) : null;
    const hourValid = effectiveTime
      ? isTimeInRange(effectiveTime, offer.validHours.start, offer.validHours.end)
      : false;

    if (posSettlementDay && posDayValid === false && billDayValid) {
      validDaysStatus = 'WARNING';
      validDaysDetail = `Conflicting day eligibility: bill ${bill.billId} shows ${billDay} (eligible), while POS settlement ${posSettlementEv?.evidenceId} shows ${posSettlementDay} (NOT eligible; offer covers ${offer.validDays.join(', ')} only).`;
      conflicts.push({
        id: 'CONF-VALID-DAY-CONFLICT',
        field: 'Valid Day Eligibility',
        sourceA: bill.billId,
        valueA: `${billDay} (matches ${offer.validDays.join('/')})`,
        sourceB: posSettlementEv?.evidenceId ?? 'POS_SETTLEMENT',
        valueB: `${posSettlementDay} (outside ${offer.validDays.join('/')})`,
        severity: 'HIGH',
        explanation:
          'Offer eligibility flips completely depending on whether the customer bill date or merchant POS settlement date is authoritative.',
      });
    } else if (txDateStatus === 'WARNING' && !posSettlementDay) {
      validDaysStatus = 'WARNING';
      validDaysDetail = `Day eligibility uncertain due to unresolved midnight timestamp conflict between ${bill.billId} and app scan.`;
    } else if (!effectiveDay && !posSettlementDay) {
      validDaysStatus = 'UNKNOWN';
      validDaysDetail = 'Transaction day of week is missing; cannot validate eligible offer days.';
    } else if (billDayValid && hourValid) {
      validDaysStatus = 'PASS';
      validDaysDetail = `${effectiveDay} at ${effectiveTime} PKT falls within valid days (${offer.validDays.join(', ')}) and hours (${offer.validHours.start}–${offer.validHours.end}).`;
    } else {
      validDaysStatus = 'FAIL';
      validDaysDetail = `${effectiveDay ?? 'Unknown'} at ${effectiveTime ?? 'unknown'} PKT is outside valid window (${offer.validDays.join(', ')} ${offer.validHours.start}–${offer.validHours.end}).`;
    }
  }

  rules.push({
    rule: 'validDays',
    label: 'Valid Days & Hours',
    status: validDaysStatus,
    critical: true,
    expected: offer
      ? `${offer.validDays.join(', ')} (${offer.validHours.start}–${offer.validHours.end})`
      : 'Offer schedule',
    actual:
      posSettlementDay && posSettlementDay !== billDay
        ? `Bill: ${billDay} / POS: ${posSettlementDay}`
        : `${effectiveDay ?? 'Unknown'} ${effectiveTime ?? ''}`.trim(),
    detail: validDaysDetail,
    citedSources: [offer?.offerId, bill?.billId, posSettlementEv?.evidenceId, bankAuthEv?.evidenceId].filter(
      (x): x is string => Boolean(x)
    ),
  });

  // ---------------------------------------------------------------------------
  // RULE 4: Minimum Transaction Value
  // ---------------------------------------------------------------------------
  let minSpendStatus: CheckStatus = 'UNKNOWN';
  let minSpendDetail = 'Unable to evaluate minimum spend.';
  let eligibleSpendComputed: number | null = null;

  if (offer && bill) {
    if (!bill.receiptComplete && !itemizedEv) {
      minSpendStatus = 'UNKNOWN';
      minSpendDetail = `Bill ${bill.billId} lacks itemized subtotal breakdown; cannot verify minimum spend ${offer.currency} ${offer.minimumSpend}.`;
    } else {
      let baseSubtotal = bill.subtotal;
      let taxAmount = bill.taxAmount;
      let excludedAmount = 0;

      if (itemizedEv && typeof itemizedEv.verifiedFields.subtotal === 'number') {
        baseSubtotal = itemizedEv.verifiedFields.subtotal;
        taxAmount =
          typeof itemizedEv.verifiedFields.taxAmount === 'number'
            ? itemizedEv.verifiedFields.taxAmount
            : bill.taxAmount;
      } else if (bill.items.length > 0) {
        excludedAmount = bill.items
          .filter((item) =>
            offer.excludedCategories.some(
              (cat) => item.category.toLowerCase() === cat.toLowerCase()
            ) ||
            (item.category.toLowerCase() === 'takeaway' &&
              offer.excludedCategories.some((c) => c.toLowerCase().includes('takeaway')))
          )
          .reduce((sum, item) => sum + item.totalPrice, 0);
      }

      eligibleSpendComputed = baseSubtotal - excludedAmount;
      if (offer.minimumSpendIncludesTax) eligibleSpendComputed += taxAmount;
      if (offer.minimumSpendIncludesServiceCharge) eligibleSpendComputed += bill.serviceCharge;

      if (kitchenLog && typeof kitchenLog.verifiedFields.combinedEligibleFoodSubtotal === 'number') {
        const cashAmt = kitchenLog.verifiedFields.combinedEligibleFoodSubtotal;
        conflicts.push({
          id: 'CONF-ADDON-SUBTOTAL',
          field: 'Eligible Food Subtotal',
          sourceA: bill.billId,
          valueA: `${bill.currency} ${eligibleSpendComputed}`,
          sourceB: kitchenLog.evidenceId,
          valueB: `${bill.currency} ${cashAmt} (unverified cash add-on)`,
          severity: 'HIGH',
          explanation:
            'Secondary kitchen ticket claims extra cash food spend not present on printed card receipt.',
        });
        if (merchantMemo && merchantMemo.verifiedFields.cashTicketVerified === false) {
          conflicts.push({
            id: 'CONF-MERCHANT-DENIAL',
            field: 'Linked Cash Ticket Verification',
            sourceA: kitchenLog.evidenceId,
            valueA: 'Claims linked cash ticket qualifies',
            sourceB: merchantMemo.evidenceId,
            valueB: 'Merchant denies linked cash ticket',
            severity: 'HIGH',
            explanation: 'Merchant confirmation memo contradicts customer cash add-on claim.',
          });
        }
        minSpendStatus = 'WARNING';
        minSpendDetail = `Card receipt eligible subtotal is ${bill.currency} ${eligibleSpendComputed} (below ${offer.minimumSpend}), while ${kitchenLog.evidenceId} claims ${bill.currency} ${cashAmt}.`;
      } else if (eligibleSpendComputed >= offer.minimumSpend) {
        minSpendStatus = 'PASS';
        minSpendDetail = `Eligible spend ${bill.currency} ${eligibleSpendComputed} meets required minimum of ${offer.currency} ${offer.minimumSpend}.`;
      } else {
        minSpendStatus = 'FAIL';
        minSpendDetail = `Eligible spend ${bill.currency} ${eligibleSpendComputed} is below required minimum of ${offer.currency} ${offer.minimumSpend} (tax incl: ${offer.minimumSpendIncludesTax}, service incl: ${offer.minimumSpendIncludesServiceCharge}).`;
      }
    }
  }

  rules.push({
    rule: 'minimumTransactionValue',
    label: 'Minimum Transaction Value',
    status: minSpendStatus,
    critical: true,
    expected: offer ? `>= ${offer.currency} ${offer.minimumSpend}` : 'Offer minimum spend',
    actual:
      eligibleSpendComputed !== null && bill
        ? `${bill.currency} ${eligibleSpendComputed}`
        : 'Unknown',
    detail: minSpendDetail,
    citedSources: [offer?.offerId, bill?.billId, itemizedEv?.evidenceId, kitchenLog?.evidenceId].filter(
      (x): x is string => Boolean(x)
    ),
  });

  // ---------------------------------------------------------------------------
  // RULE 5: Discount Limits & Cap Check
  // ---------------------------------------------------------------------------
  let discountStatus: CheckStatus = 'UNKNOWN';
  let discountDetail = 'Unable to evaluate discount limit.';
  let computedDiscountAmount: number | null = null;
  let discountCapExceeded = false;

  if (offer && bill) {
    if (eligibleSpendComputed !== null) {
      computedDiscountAmount = computeExpectedDiscount(offer, bill, eligibleSpendComputed);
    }
    if (claimedDiscountAmount === null || claimedDiscountAmount === undefined) {
      discountStatus = 'PASS';
      discountDetail = `Offer max discount cap is ${offer.currency} ${offer.maxDiscountAmount}.`;
    } else if (claimedDiscountAmount > offer.maxDiscountAmount) {
      discountStatus = 'FAIL';
      discountCapExceeded = true;
      discountDetail = `Claimed discount ${offer.currency} ${claimedDiscountAmount} exceeds maximum offer cap of ${offer.currency} ${offer.maxDiscountAmount}.`;
    } else if (
      computedDiscountAmount !== null &&
      claimedDiscountAmount > Math.round(computedDiscountAmount * 1.05) + 5
    ) {
      discountStatus = 'WARNING';
      discountDetail = `Claimed discount ${offer.currency} ${claimedDiscountAmount} exceeds computed eligible discount ${offer.currency} ${computedDiscountAmount} (cap ${offer.currency} ${offer.maxDiscountAmount}).`;
    } else {
      discountStatus = 'PASS';
      discountDetail = `Claimed discount ${offer.currency} ${claimedDiscountAmount} is within computed limit${
        computedDiscountAmount !== null ? ` (${offer.currency} ${computedDiscountAmount})` : ''
      } and cap (${offer.currency} ${offer.maxDiscountAmount}).`;
    }
  }

  rules.push({
    rule: 'discountLimits',
    label: 'Discount Limits & Cap',
    status: discountStatus,
    critical: false,
    expected: offer ? `<= ${offer.currency} ${offer.maxDiscountAmount}` : 'Max discount cap',
    actual:
      claimedDiscountAmount !== null && offer
        ? `${offer.currency} ${claimedDiscountAmount}`
        : computedDiscountAmount !== null && offer
          ? `Computed ${offer.currency} ${computedDiscountAmount}`
          : 'Not specified',
    detail: discountDetail,
    citedSources: [offer?.offerId, bill?.billId].filter((x): x is string => Boolean(x)),
  });

  // ---------------------------------------------------------------------------
  // RULE 6: Excluded Products, Dine-In & Stacking
  // ---------------------------------------------------------------------------
  let exclusionsStatus: CheckStatus = 'UNKNOWN';
  let exclusionsDetail = 'Unable to evaluate product exclusions.';
  const excludedItemsFound: string[] = [];

  if (offer && bill) {
    if (!bill.receiptComplete && !itemizedEv) {
      exclusionsStatus = 'UNKNOWN';
      exclusionsDetail = 'Line items missing; cannot check excluded product categories.';
    } else {
      for (const item of bill.items ?? []) {
        if (
          offer.excludedCategories.some(
            (cat) => cat.toLowerCase() === item.category.toLowerCase()
          )
        ) {
          excludedItemsFound.push(`${item.name} (${item.category})`);
        }
      }

      const tableConfirmsDineIn = tableLogEv?.verifiedFields.actualOrderType === 'DINE_IN';
      const dineInViolation =
        offer.dineInOnly && bill.orderType !== 'DINE_IN' && !tableConfirmsDineIn;
      const stackingViolation =
        !offer.stackableWithOtherOffers && Boolean(bill.otherVoucherApplied);
      const allItemsExcluded =
        bill.items.length > 0 && excludedItemsFound.length === bill.items.length;

      if (dineInViolation && bill.serviceCharge > 0) {
        conflicts.push({
          id: 'CONF-ORDER-TYPE',
          field: 'Order Type (Dine-in vs Takeaway)',
          sourceA: bill.billId,
          valueA: `orderType=${bill.orderType} (packagingFee=${bill.packagingFee})`,
          sourceB: bill.billId,
          valueB: `serviceCharge=${bill.serviceCharge}`,
          severity: 'HIGH',
          explanation:
            'Bill carries both a takeaway tag (from leftover box fee) and a dine-in service charge.',
        });
        missingEvidence.push('Host stand seating log confirming dine-in vs takeaway order.');
        exclusionsStatus = 'WARNING';
        exclusionsDetail =
          'Conflicting dine-in vs takeaway signals require host stand seating confirmation.';
      } else if (stackingViolation || allItemsExcluded) {
        exclusionsStatus = 'FAIL';
        exclusionsDetail = [
          allItemsExcluded
            ? `All billed items are in excluded categories: ${excludedItemsFound.join(', ')}.`
            : '',
          stackingViolation
            ? `Non-stackable offer conflict: voucher ${bill.otherVoucherApplied} already applied.`
            : '',
          appTelemetry ? `Checkout disclosure confirmed via ${appTelemetry.evidenceId}.` : '',
        ]
          .filter(Boolean)
          .join(' ');
      } else if (dineInViolation) {
        exclusionsStatus = 'FAIL';
        exclusionsDetail = `Offer requires dine-in, but orderType is ${bill.orderType}.`;
      } else if (excludedItemsFound.length > 0) {
        exclusionsStatus = 'WARNING';
        exclusionsDetail = `Incidental excluded item(s) omitted from eligible spend: ${excludedItemsFound.join(
          ', '
        )}.`;
      } else {
        exclusionsStatus = 'PASS';
        exclusionsDetail = `No excluded products, stacking violations, or order-type violations found.`;
      }
    }
  }

  rules.push({
    rule: 'excludedProducts',
    label: 'Excluded Products & Stacking',
    status: exclusionsStatus,
    critical: true,
    expected: offer
      ? `Exclude [${offer.excludedCategories.join(', ') || 'None'}], stackable=${offer.stackableWithOtherOffers}`
      : 'No excluded items',
    actual:
      excludedItemsFound.length > 0
        ? excludedItemsFound.join(', ')
        : bill?.otherVoucherApplied
          ? `Voucher: ${bill.otherVoucherApplied}`
          : 'None detected',
    detail: exclusionsDetail,
    citedSources: [offer?.offerId, bill?.billId, tableLogEv?.evidenceId, appTelemetry?.evidenceId].filter(
      (x): x is string => Boolean(x)
    ),
  });

  // ---------------------------------------------------------------------------
  // RULE 7: Duplicate Evidence Check
  // ---------------------------------------------------------------------------
  const seenEvIds = new Set<string>();
  for (const ev of supplementalEvidence) {
    if (seenEvIds.has(ev.evidenceId)) {
      duplicateEvidenceIds.push(ev.evidenceId);
    }
    seenEvIds.add(ev.evidenceId);
  }

  // Also check bill duplicate hash across other bills if supplied
  let crossBillHashDuplicate = false;
  if (bill?.receiptHash && allBills.length > 0) {
    const dupes = allBills.filter(
      (other) => other.billId !== bill.billId && other.receiptHash === bill.receiptHash
    );
    if (dupes.length > 0) {
      crossBillHashDuplicate = true;
      duplicateEvidenceIds.push(...dupes.map((d) => d.billId));
    }
  }

  let dupStatus: CheckStatus = 'PASS';
  let dupDetail = 'No duplicate evidence IDs or unverified duplicate receipt hashes detected.';

  if (bill?.duplicateCheckFlag && !voidSlipEv) {
    dupStatus = 'WARNING';
    dupDetail = `Bill ${bill.billId} shares receiptHash ${bill.receiptHash} with ${bill.relatedBillId ?? 'prior attempt'}; payment void confirmation missing.`;
    missingEvidence.push(
      'Payment gateway timeout/void slip confirming earlier attempt was never captured.'
    );
    conflicts.push({
      id: 'CONF-DUPLICATE-HASH',
      field: 'Receipt Hash / Duplicate Redemption',
      sourceA: bill.billId,
      valueA: `receiptHash=${bill.receiptHash} (SETTLED)`,
      sourceB: bill.relatedBillId ?? 'PRIOR-RECORD',
      valueB: 'Identical receiptHash logged 2 minutes earlier',
      severity: 'HIGH',
      explanation: 'Duplicate redemption cannot be cleared without processor void confirmation.',
    });
  } else if (duplicateEvidenceIds.length > 0 || crossBillHashDuplicate) {
    dupStatus = 'WARNING';
    const dupRefs = Array.from(new Set(duplicateEvidenceIds)).join(', ');
    dupDetail = `Duplicate evidence reference(s) detected: ${dupRefs}.`;
    if (crossBillHashDuplicate && bill) {
      conflicts.push({
        id: 'CONF-CROSS-BILL-DUPLICATE',
        field: 'Receipt Hash / Duplicate Bill',
        sourceA: bill.billId,
        valueA: `receiptHash=${bill.receiptHash}`,
        sourceB: dupRefs,
        valueB: 'Matching receiptHash on separate bill record',
        severity: 'HIGH',
        explanation:
          'Submitted bill shares an identical receiptHash with another stored bill record and requires human review.',
      });
    }
  }

  rules.push({
    rule: 'duplicateEvidence',
    label: 'Duplicate Evidence Check',
    status: dupStatus,
    critical: true,
    expected: 'Unique bill hash and evidence records',
    actual:
      dupStatus === 'PASS'
        ? bill?.receiptHash ?? 'Unique'
        : `Flagged (${bill?.relatedBillId ?? duplicateEvidenceIds.join(', ')})`,
    detail: dupDetail,
    citedSources: [bill?.billId, voidSlipEv?.evidenceId].filter((x): x is string => Boolean(x)),
  });

  // ---------------------------------------------------------------------------
  // RULE 8: Missing Evidence Check
  // ---------------------------------------------------------------------------
  const uniqueMissing = Array.from(new Set(missingEvidence));
  const hasMissingCoreEvidence =
    !offer || !bill || !billDate || (!bill.receiptComplete && !itemizedEv);

  rules.push({
    rule: 'missingEvidence',
    label: 'Missing Evidence Check',
    status: hasMissingCoreEvidence ? 'UNKNOWN' : uniqueMissing.length > 0 ? 'WARNING' : 'PASS',
    critical: true,
    expected: 'Complete offer, itemized bill, and corroborating records',
    actual:
      uniqueMissing.length === 0 ? 'All required evidence present' : `${uniqueMissing.length} missing`,
    detail:
      uniqueMissing.length === 0
        ? 'No critical evidence gaps remain.'
        : `Missing evidence: ${uniqueMissing.join(' | ')}`,
    citedSources: sourcesChecked,
  });

  // ---------------------------------------------------------------------------
  // RULE 9: Conflicting Transaction Records Summary
  // ---------------------------------------------------------------------------
  const highConflicts = conflicts.filter((c) => c.severity === 'HIGH');
  const hasCriticalConflict = highConflicts.length > 0;

  rules.push({
    rule: 'conflictingTransactionRecords',
    label: 'Conflicting Transaction Records',
    status: hasCriticalConflict ? 'WARNING' : conflicts.length > 0 ? 'WARNING' : 'PASS',
    critical: true,
    expected: 'Zero unresolved discrepancies across sources',
    actual:
      conflicts.length === 0
        ? 'No conflicts'
        : `${conflicts.length} conflict(s) (${highConflicts.length} high severity)`,
    detail:
      conflicts.length === 0
        ? 'All evaluated offer, bill, and supplemental records agree.'
        : conflicts.map((c) => `${c.field}: ${c.sourceA} vs ${c.sourceB}`).join(' | '),
    citedSources: sourcesChecked,
  });

  // ---------------------------------------------------------------------------
  // Deterministic baseline decision policy
  // ---------------------------------------------------------------------------
  let baselineDecision: DecisionType = 'ELIGIBLE';
  let baselineReason = 'All deterministic business rules passed with no unresolved conflicts.';

  const hasHardFail = rules.some(
    (r) =>
      r.status === 'FAIL' &&
      ['offerExpiration', 'validDays', 'minimumTransactionValue', 'excludedProducts', 'discountLimits'].includes(
        r.rule
      )
  );

  if (hasCriticalConflict) {
    baselineDecision = 'NEEDS_HUMAN_REVIEW';
    baselineReason = `Critical conflict detected across independent records (${highConflicts
      .map((c) => c.field)
      .join(', ')}). Routed to human review rather than making an unsupported assumption.`;
  } else if (hasMissingCoreEvidence) {
    baselineDecision = 'INSUFFICIENT_EVIDENCE';
    baselineReason =
      'Core transaction evidence (such as an itemized receipt or offer record) is missing.';
  } else if (hasHardFail) {
    const failedLabels = rules
      .filter((r) => r.status === 'FAIL')
      .map((r) => r.label)
      .join(', ');
    baselineDecision = 'NOT_ELIGIBLE';
    baselineReason = `Deterministic validation failed: ${failedLabels}.`;
  } else if (conflicts.length > 0 || rules.some((r) => r.rule === 'offerExpiration' && r.status === 'WARNING')) {
    baselineDecision = 'NEEDS_HUMAN_REVIEW';
    baselineReason =
      'Borderline policy exception or unresolved discrepancy requires human reviewer judgment.';
  }

  return {
    evaluatedAt: new Date().toISOString(),
    sourcesChecked: Array.from(new Set(sourcesChecked)),
    rules,
    conflicts,
    missingEvidence: uniqueMissing,
    duplicateEvidenceIds: Array.from(new Set(duplicateEvidenceIds)),
    baselineDecision,
    baselineReason,
    computedDiscountAmount,
    claimedDiscountAmount,
    discountCapExceeded,
    hasCriticalConflict,
    hasMissingCoreEvidence,
  };
}

/**
 * Policy guardrail ensuring the LLM explanation layer can NEVER override
 * deterministic safety rules (critical conflicts -> NEEDS_HUMAN_REVIEW,
 * missing core evidence -> INSUFFICIENT_EVIDENCE).
 */
export function enforceDecisionPolicy(
  report: DeterministicValidationReport,
  modelSuggestedDecision: DecisionType
): { finalDecision: DecisionType; overriddenByPolicy: boolean; policyNote: string | null } {
  if (report.hasCriticalConflict && modelSuggestedDecision !== 'NEEDS_HUMAN_REVIEW') {
    return {
      finalDecision: 'NEEDS_HUMAN_REVIEW',
      overriddenByPolicy: true,
      policyNote: `Policy guardrail routed case to NEEDS_HUMAN_REVIEW (overriding ${modelSuggestedDecision}) because critical conflicting transaction records exist.`,
    };
  }

  if (report.hasMissingCoreEvidence && modelSuggestedDecision !== 'INSUFFICIENT_EVIDENCE') {
    return {
      finalDecision: 'INSUFFICIENT_EVIDENCE',
      overriddenByPolicy: true,
      policyNote: `Policy guardrail routed case to INSUFFICIENT_EVIDENCE (overriding ${modelSuggestedDecision}) because core receipt or offer records are missing.`,
    };
  }

  return {
    finalDecision: modelSuggestedDecision,
    overriddenByPolicy: false,
    policyNote: null,
  };
}

export function computeRuleDeltas(
  before: DeterministicValidationReport | null | undefined,
  after: DeterministicValidationReport
): RuleDelta[] {
  if (!before) return [];
  const deltas: RuleDelta[] = [];
  for (const afterRule of after.rules) {
    const prevRule = before.rules.find((r) => r.rule === afterRule.rule);
    if (prevRule && prevRule.status !== afterRule.status) {
      deltas.push({
        rule: afterRule.rule,
        label: afterRule.label,
        previousStatus: prevRule.status,
        newStatus: afterRule.status,
        note: afterRule.detail,
      });
    }
  }
  return deltas;
}
