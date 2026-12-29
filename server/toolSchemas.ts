export interface JsonSchema {
  type: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean';
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: Array<string | number | boolean>;
  minLength?: number;
  nullable?: boolean;
}

export interface ToolSchemaContract {
  name:
    | 'getOfferTerms'
    | 'getBillEvidence'
    | 'searchPastCases'
    | 'compareEvidence'
    | 'reevaluateDecision';
  description: string;
  inputSchema: JsonSchema;
  outputSchema: JsonSchema;
}

export const TOOL_SCHEMAS: Record<ToolSchemaContract['name'], ToolSchemaContract> = {
  getOfferTerms: {
    name: 'getOfferTerms',
    description:
      'Lookup authoritative merchant offer rules from offers.json including expiry, valid days/hours, minimum spend, discount cap, and excluded categories.',
    inputSchema: {
      type: 'object',
      properties: {
        offerId: { type: 'string', minLength: 1, description: 'Unique offer identifier, e.g. OFF-BGL-009.' },
      },
      required: ['offerId'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        found: { type: 'boolean' },
        source: { type: 'string', enum: ['offers.json'] },
        offer: { type: 'object', nullable: true },
      },
      required: ['found', 'source', 'offer'],
    },
  },

  getBillEvidence: {
    name: 'getBillEvidence',
    description:
      'Retrieve bill and transaction evidence from bills.json including date, day of week, line items, taxes, service charges, completeness, and duplicate hash flags.',
    inputSchema: {
      type: 'object',
      properties: {
        billId: { type: 'string', minLength: 1, description: 'Unique bill identifier, e.g. BILL-9049.' },
      },
      required: ['billId'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        found: { type: 'boolean' },
        source: { type: 'string', enum: ['bills.json'] },
        bill: { type: 'object', nullable: true },
      },
      required: ['found', 'source', 'bill'],
    },
  },

  searchPastCases: {
    name: 'searchPastCases',
    description:
      'Search historical resolved disputes in pastCases.json matching merchantId and/or issueType for precedent alignment.',
    inputSchema: {
      type: 'object',
      properties: {
        merchantId: { type: 'string', minLength: 1, description: 'Merchant identifier, e.g. MRC-TERRACE-09.' },
        issueType: { type: 'string', description: 'Dispute issue type, e.g. WEEKEND_DATE_CONFLICT.' },
      },
      required: ['merchantId', 'issueType'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string', enum: ['pastCases.json'] },
        totalMatches: { type: 'integer' },
        matches: { type: 'array', items: { type: 'object' } },
      },
      required: ['source', 'totalMatches', 'matches'],
    },
  },

  compareEvidence: {
    name: 'compareEvidence',
    description:
      'Execute deterministic business rule comparison across offer terms, bill evidence, precedents, and supplemental records covering expiration, valid days, minimum spend, discount limits, exclusions, transaction date, duplicates, missing records, and conflicts.',
    inputSchema: {
      type: 'object',
      properties: {
        offerId: { type: 'string' },
        billId: { type: 'string' },
        merchantId: { type: 'string' },
        issueType: { type: 'string' },
        claimedDiscountAmount: { type: 'number', nullable: true },
      },
      required: ['offerId', 'billId', 'merchantId', 'issueType'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        sourcesEvaluated: { type: 'array', items: { type: 'string' } },
        totalRecords: { type: 'integer' },
        minimumSpendCheck: { type: 'object' },
        expiryCheck: { type: 'object' },
        validDaysAndHoursCheck: { type: 'object' },
        exclusionsCheck: { type: 'object' },
        consistencyCheck: { type: 'object' },
        precedentMatches: { type: 'array', items: { type: 'object' } },
        deterministicValidation: { type: 'object', nullable: true },
      },
      required: [
        'sourcesEvaluated',
        'totalRecords',
        'minimumSpendCheck',
        'expiryCheck',
        'validDaysAndHoursCheck',
        'exclusionsCheck',
        'consistencyCheck',
        'precedentMatches',
      ],
    },
  },

  reevaluateDecision: {
    name: 'reevaluateDecision',
    description:
      'Preserve the prior decision and compare deterministic validation results before and after newly submitted evidence arrives.',
    inputSchema: {
      type: 'object',
      properties: {
        caseId: { type: 'string', minLength: 1 },
        newEvidenceId: { type: 'string', minLength: 1 },
      },
      required: ['caseId', 'newEvidenceId'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        ready: { type: 'boolean' },
        previousDecision: { type: 'string', nullable: true },
        previousConfidence: { type: 'number', nullable: true },
        comparisonBefore: { type: 'object', nullable: true },
        comparisonAfter: { type: 'object', nullable: true },
        validationBefore: { type: 'object', nullable: true },
        validationAfter: { type: 'object', nullable: true },
        ruleDeltas: { type: 'array', items: { type: 'object' } },
      },
      required: ['ready', 'previousDecision', 'previousConfidence'],
    },
  },
};

export const STRUCTURED_DECISION_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    decision: {
      type: 'string',
      enum: ['ELIGIBLE', 'NOT_ELIGIBLE', 'NEEDS_HUMAN_REVIEW', 'INSUFFICIENT_EVIDENCE'],
    },
    confidence: { type: 'integer' },
    evidence: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          sourceId: { type: 'string' },
          sourceType: { type: 'string' },
          summary: { type: 'string' },
        },
        required: ['sourceId', 'sourceType', 'summary'],
      },
    },
    conflicts: { type: 'array', items: { type: 'object' } },
    missingEvidence: { type: 'array', items: { type: 'string' } },
    explanation: { type: 'string' },
    recommendedAction: { type: 'string' },
    requiresHumanApproval: { type: 'boolean', enum: [true] },
  },
  required: [
    'decision',
    'confidence',
    'evidence',
    'conflicts',
    'missingEvidence',
    'explanation',
    'recommendedAction',
    'requiresHumanApproval',
  ],
};

export function validateAgainstSchema(
  value: unknown,
  schema: JsonSchema,
  path = '$'
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (value === null) {
    if (schema.nullable) return { valid: true, errors: [] };
    return { valid: false, errors: [`${path}: expected ${schema.type}, received null`] };
  }

  if (schema.enum && !schema.enum.includes(value as string | number | boolean)) {
    errors.push(`${path}: value ${JSON.stringify(value)} not in enum ${JSON.stringify(schema.enum)}`);
  }

  switch (schema.type) {
    case 'object': {
      if (typeof value !== 'object' || Array.isArray(value)) {
        errors.push(`${path}: expected object`);
        break;
      }
      const record = value as Record<string, unknown>;
      for (const reqKey of schema.required ?? []) {
        if (!(reqKey in record) || record[reqKey] === undefined) {
          errors.push(`${path}.${reqKey}: required field missing`);
        }
      }
      for (const [key, propSchema] of Object.entries(schema.properties ?? {})) {
        if (key in record && record[key] !== undefined) {
          const nested = validateAgainstSchema(record[key], propSchema, `${path}.${key}`);
          errors.push(...nested.errors);
        }
      }
      break;
    }
    case 'array': {
      if (!Array.isArray(value)) {
        errors.push(`${path}: expected array`);
        break;
      }
      if (schema.items) {
        value.forEach((item, idx) => {
          const nested = validateAgainstSchema(item, schema.items!, `${path}[${idx}]`);
          errors.push(...nested.errors);
        });
      }
      break;
    }
    case 'string':
      if (typeof value !== 'string') {
        errors.push(`${path}: expected string`);
      } else if (schema.minLength !== undefined && value.length < schema.minLength) {
        errors.push(`${path}: expected string length >= ${schema.minLength}`);
      }
      break;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        errors.push(`${path}: expected finite number`);
      }
      break;
    case 'integer':
      if (typeof value !== 'number' || !Number.isInteger(value)) {
        errors.push(`${path}: expected integer`);
      }
      break;
    case 'boolean':
      if (typeof value !== 'boolean') errors.push(`${path}: expected boolean`);
      break;
  }

  return { valid: errors.length === 0, errors };
}

export function getGeminiToolDeclarations() {
  return Object.values(TOOL_SCHEMAS)
    .filter((t) => t.name !== 'reevaluateDecision')
    .map((t) => ({
      type: 'function' as const,
      name: t.name,
      description: t.description,
      parameters: t.inputSchema,
    }));
}
