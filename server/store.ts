import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AuditLogEntry,
  BillRecord,
  DisputeCase,
  NewEvidenceItem,
  OfferRecord,
  PastCaseRecord,
} from '../shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LOCAL_DATA_DIR = path.resolve(__dirname, 'data');
const DATA_DIR = fs.existsSync(path.join(LOCAL_DATA_DIR, 'offers.json'))
  ? LOCAL_DATA_DIR
  : path.resolve(process.cwd(), 'server', 'data');
const RUNTIME_STATE_FILE = path.resolve(DATA_DIR, 'runtime_state.json');

interface RuntimeState {
  cases: DisputeCase[];
  auditLogs: AuditLogEntry[];
  customEvidence: NewEvidenceItem[];
}

function assertInsideDataDir(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid data file path.');
  }
  return resolved;
}

function readJsonFile<T>(filename: string): T {
  const fullPath = assertInsideDataDir(path.join(DATA_DIR, filename));
  const raw = fs.readFileSync(fullPath, 'utf-8');
  return JSON.parse(raw) as T;
}

const seedOffers = readJsonFile<OfferRecord[]>('offers.json');
const seedBills = readJsonFile<BillRecord[]>('bills.json');
const seedPastCases = readJsonFile<PastCaseRecord[]>('pastCases.json');
const seedNewEvidence = readJsonFile<NewEvidenceItem[]>('newEvidence.json');
const seedCases = readJsonFile<DisputeCase[]>('cases.json');

function loadInitialState(): RuntimeState {
  try {
    const safePath = assertInsideDataDir(RUNTIME_STATE_FILE);
    if (fs.existsSync(safePath)) {
      const raw = fs.readFileSync(safePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<RuntimeState>;
      if (Array.isArray(parsed.cases) && Array.isArray(parsed.auditLogs)) {
        const existingIds = new Set(parsed.cases.map((c) => c.caseId));
        const missingSeeds = seedCases
          .filter((seed) => !existingIds.has(seed.caseId))
          .map((seed) => structuredClone(seed));
        return {
          cases: [...parsed.cases, ...missingSeeds],
          auditLogs: parsed.auditLogs,
          customEvidence: Array.isArray(parsed.customEvidence) ? parsed.customEvidence : [],
        };
      }
    }
  } catch {
    // Fall back to clean seed state if runtime file is unreadable
  }

  const initialAuditLogs: AuditLogEntry[] = [
    {
      id: 'AUD-INIT-001',
      timestamp: '2026-12-27T08:00:00+05:00',
      caseId: null,
      actor: 'SYSTEM',
      action: 'INVESTIGATION_STARTED',
      summary: `FairDeal AI initialized with ${seedCases.length} fictional Bogo Liv disputes, ${seedOffers.length} offers, ${seedBills.length} bills, ${seedPastCases.length} historical precedents, and ${seedNewEvidence.length} supplemental evidence items.`,
      metadata: {
        offersLoaded: seedOffers.length,
        billsLoaded: seedBills.length,
        pastCasesLoaded: seedPastCases.length,
        newEvidenceLoaded: seedNewEvidence.length,
      },
    },
  ];

  return {
    cases: structuredClone(seedCases),
    auditLogs: initialAuditLogs,
    customEvidence: [],
  };
}

let state: RuntimeState = loadInitialState();

function persistState(): void {
  try {
    const safePath = assertInsideDataDir(RUNTIME_STATE_FILE);
    const tmpPath = assertInsideDataDir(path.join(DATA_DIR, 'runtime_state.tmp.json'));
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, safePath);
  } catch (err) {
    console.error('Failed to persist runtime state:', err);
  }
}

export function getOffers(): OfferRecord[] {
  return seedOffers;
}

export function getBills(): BillRecord[] {
  return seedBills;
}

export function getPastCases(): PastCaseRecord[] {
  return seedPastCases;
}

export function getAllAvailableEvidence(): NewEvidenceItem[] {
  return [...seedNewEvidence, ...state.customEvidence];
}

export function getEvidenceById(evidenceId: string): NewEvidenceItem | undefined {
  return getAllAvailableEvidence().find((item) => item.evidenceId === evidenceId);
}

export function addCustomEvidence(item: NewEvidenceItem): NewEvidenceItem {
  state.customEvidence.push(item);
  persistState();
  return item;
}

export function getCases(): DisputeCase[] {
  return state.cases;
}

export function getCaseById(caseId: string): DisputeCase | undefined {
  return state.cases.find((c) => c.caseId === caseId);
}

export function updateCase(updated: DisputeCase): DisputeCase {
  const index = state.cases.findIndex((c) => c.caseId === updated.caseId);
  if (index === -1) {
    throw new Error(`Case ${updated.caseId} not found.`);
  }
  updated.updatedAt = new Date().toISOString();
  state.cases[index] = updated;
  persistState();
  return updated;
}

export function getAuditLogs(caseId?: string): AuditLogEntry[] {
  const sorted = [...state.auditLogs].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );
  if (caseId) {
    return sorted.filter((entry) => entry.caseId === caseId);
  }
  return sorted;
}

export function appendAuditLog(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): AuditLogEntry {
  const fullEntry: AuditLogEntry = {
    id: `AUD-${Date.now()}-${Math.floor(Math.random() * 1000)
      .toString()
      .padStart(3, '0')}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  state.auditLogs.push(fullEntry);
  persistState();
  return fullEntry;
}
