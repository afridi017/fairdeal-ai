# FairDeal AI

**Intelligent Offer Dispute & Trust Resolution Agent**  
Built for **BuildSprint 2026 by GDG Peshawar**, sponsored by **Bogo Liv** (Category 3 — AI Agents for Trust and Support).

FairDeal AI investigates customer–merchant offer disputes across multiple independent evidence sources, validates 9 deterministic TypeScript business rules, explains outcomes through Google Cloud Agent Platform (Vertex AI), revises decisions when new evidence arrives, and enforces explicit human approval before final resolution.

## Architecture

- **Frontend** (`src/`): React 19, TypeScript, Tailwind CSS v4 (dark navy & emerald fintech workspace).
  - **Overview** — Total disputes, pending reviews, approved/rejected recommendations, outcome distribution, priority queue, and recent activity.
  - **Disputes** — Searchable/filterable directory with an integrated **Review queue** tab.
  - **Investigation Workspace** — Steps A–J timeline, animated re-evaluation diff timeline, Supporting / Conflicting / Missing evidence comparison, AI agent tool call trace, deterministic 9-rule table, supplemental evidence attachment, and explicit human approval / escalation controls.
  - **Evidence Explorer** — Searchable browser across all four independent fictional datasets.
  - **Activity Logs** — Immutable chronological audit log of every tool call, investigation run, evidence upload, and human decision.
  - **Settings** — Governance policy status, live `/api/health` runtime info (Vertex AI / ADC mode), and JSON Schema contracts for all five tools.
- **Backend** (`server.ts`, `server/`): Express REST API + Vite middleware in development + static SPA serving from `dist/` in production (`process.env.PORT`).
- **AI Layer** (`server/gemini.ts`, `server/agent.ts`): Server-side `@google/genai` configured for **Google Cloud Agent Platform (Vertex AI)** using **Application Default Credentials (ADC)**. No Gemini API key is used in production.
  - Explicitly parses `GOOGLE_GENAI_USE_ENTERPRISE=1` (as well as `true`/`yes`) and passes `{ enterprise: true, project, location }` to `GoogleGenAI` — working around `@google/genai@2.4.0`'s internal env parser which only treats `'true'` as boolean true.
  - When `NODE_ENV=production` or `GOOGLE_GENAI_USE_ENTERPRISE=1`, the server strictly enforces Vertex AI + ADC and never falls back to an API key.
- **Deterministic Rules & Tools** (`server/rules.ts`, `server/tools.ts`, `server/toolSchemas.ts`):
  - `getOfferTerms(offerId)`
  - `getBillEvidence(billId)`
  - `searchPastCases(merchantId, issueType)`
  - `compareEvidence(evidenceRecords)` — validates offer expiration, valid days, minimum transaction value, discount limits, excluded products, transaction date, duplicate evidence, missing evidence, and conflicting transaction records.
  - `reevaluateDecision(caseId, newEvidenceId)`
- **Fictional Seed Datasets** (`server/data/`):
  - `offers.json` (9 offers)
  - `bills.json` (9 bills)
  - `pastCases.json` (11 precedents)
  - `newEvidence.json` (9 supplemental evidence records)
  - `cases.json` (9 dispute cases)

## API Endpoints

- `GET /api/health` — Cloud Run health check (returns non-secret Vertex AI / ADC runtime mode, model, uptime, and guardrail status).
- `GET /api/tools/schemas` — Draft-07 JSON Schema contracts for all 5 tools and `StructuredDecision`.
- `GET /api/dashboard`
- `GET /api/cases`
- `GET /api/cases/:id`
- `POST /api/cases/:id/investigate`
- `POST /api/cases/:id/evidence`
- `POST /api/cases/:id/reevaluate`
- `POST /api/cases/:id/approve`
- `POST /api/cases/:id/request-review`
- `GET /api/audit`
- `GET /api/evidence`

## Environment Variables

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `GOOGLE_GENAI_USE_ENTERPRISE` | Yes (prod) | `1` in `Dockerfile` | Enables Google Cloud Agent Platform (Vertex AI) mode via ADC (BuildSprint 2026 requirement). |
| `GOOGLE_CLOUD_PROJECT` | Yes (prod) | — | Your Google Cloud Project ID for Vertex AI requests. |
| `GOOGLE_CLOUD_LOCATION` | Yes (prod) | `global` | Vertex AI location (e.g. `asia-south1` or `global` if your model alias requires global routing). |
| `GEMINI_MODEL` | No | `gemini-helium` | Optional model alias override for Vertex AI. |
| `PORT` | No | `3000` (dev) / `8080` (container) | Port Express listens on (`0.0.0.0`). Injected automatically by Cloud Run. |
| `VITE_API_BASE_URL` | No | `""` (same-origin) | Leave empty on Cloud Run so the SPA uses same-origin `/api/*` paths. Set only if hosting frontend separately. |
| `GEMINI_API_KEY` | Dev only | — | Ignored whenever `NODE_ENV=production` or `GOOGLE_GENAI_USE_ENTERPRISE=1` is set. Never configure in Cloud Run production. |

## Security & Human Control Guardrails

- All Gemini / Vertex AI calls execute **server-side only** via Application Default Credentials.
- No API keys, service account JSON files, or secrets exist in frontend code or Git history (`.gitignore` and `.dockerignore` exclude `.env*`, `*-key.json`, `service-account*.json`, `*.pem`, and `server/data/runtime_state.json`).
- FairDeal AI never transfers funds, issues rewards, or contacts customers/merchants automatically.

## Google Cloud Run Deployment (`asia-south1`)

### Prerequisites

1. Replace `<YOUR_PROJECT_ID>` with your actual GCP project ID with billing enabled.
2. Enable required APIs:
   ```bash
   gcloud config set project <YOUR_PROJECT_ID>
   gcloud services enable \
     run.googleapis.com \
     aiplatform.googleapis.com \
     artifactregistry.googleapis.com \
     cloudbuild.googleapis.com
   ```
3. Ensure the Cloud Run runtime service account has the **Vertex AI User** role (`roles/aiplatform.user`):
   ```bash
   PROJECT_NUMBER=$(gcloud projects describe <YOUR_PROJECT_ID> --format="value(projectNumber)")
   gcloud projects add-iam-policy-binding <YOUR_PROJECT_ID> \
     --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" \
     --role="roles/aiplatform.user"
   ```

### Deploy directly from source to Cloud Run (`asia-south1`)

```bash
gcloud run deploy fairdeal-ai \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --port 8080 \
  --set-env-vars "NODE_ENV=production,GOOGLE_GENAI_USE_ENTERPRISE=1,GOOGLE_CLOUD_PROJECT=<YOUR_PROJECT_ID>,GOOGLE_CLOUD_LOCATION=asia-south1"
```

> **Model region note:** If your chosen `GEMINI_MODEL` is served from the Vertex AI `global` endpoint rather than `asia-south1`, deploy Cloud Run in `asia-south1` while setting `GOOGLE_CLOUD_LOCATION=global`.

### Verify deployment

```bash
SERVICE_URL=$(gcloud run services describe fairdeal-ai --region asia-south1 --format="value(status.url)")
curl -s "${SERVICE_URL}/api/health"
```

Expected response includes `"mode": "vertex-ai"`, `"auth": "adc"`, `"enterpriseFlag": true`, `"vertexProjectConfigured": true`, and `"humanApprovalEnforced": true`.

## Production Persistence Note

This demo stores runtime case mutations and audit logs in `server/data/runtime_state.json`. Cloud Run container filesystems are ephemeral across instance restarts or horizontal scale-out. For durable multi-instance production persistence beyond a single warm container, connect Firestore or Cloud SQL.

## Local Development

```bash
npm install
# Option A: Test Vertex AI + ADC locally
gcloud auth application-default login
GOOGLE_GENAI_USE_ENTERPRISE=1 GOOGLE_CLOUD_PROJECT=<YOUR_PROJECT_ID> GOOGLE_CLOUD_LOCATION=asia-south1 npm run dev

# Option B: Production build check
npm run build
npm run lint
```
