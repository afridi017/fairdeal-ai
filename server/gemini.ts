import { GoogleGenAI } from '@google/genai';

export interface GeminiConfigSummary {
  mode: 'vertex-ai' | 'gemini-api-dev' | 'unconfigured';
  auth: 'adc' | 'api-key-dev' | 'none';
  enterpriseFlag: boolean;
  vertexProjectConfigured: boolean;
  vertexLocation: string | null;
  model: string;
  geminiConfigured: boolean;
}

let cachedClient: GoogleGenAI | null = null;
let cachedSignature: string | null = null;

export const INVESTIGATION_MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-helium';

function parseBooleanFlag(raw: string | undefined): boolean {
  if (!raw) return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes';
}

/**
 * Resolves whether Vertex AI / Google Cloud Agent Platform mode is active.
 * Note: @google/genai 2.4.0's internal env parser only checks `=== 'true'`,
 * so we explicitly parse GOOGLE_GENAI_USE_ENTERPRISE=1 here and pass `enterprise: true`.
 * Production (NODE_ENV=production) strictly enforces Vertex AI + ADC and never uses an API key.
 */
export function isVertexEnterpriseMode(): boolean {
  if (parseBooleanFlag(process.env.GOOGLE_GENAI_USE_ENTERPRISE)) return true;
  if (parseBooleanFlag(process.env.GOOGLE_GENAI_USE_VERTEXAI)) return true;
  if (process.env.NODE_ENV === 'production') return true;
  return false;
}

export function getGeminiConfigSummary(): GeminiConfigSummary {
  const enterpriseFlag =
    parseBooleanFlag(process.env.GOOGLE_GENAI_USE_ENTERPRISE) ||
    parseBooleanFlag(process.env.GOOGLE_GENAI_USE_VERTEXAI);
  const useVertex = isVertexEnterpriseMode();
  const project = process.env.GOOGLE_CLOUD_PROJECT?.trim() || '';
  const location = process.env.GOOGLE_CLOUD_LOCATION?.trim() || 'global';
  const devApiKey = process.env.GEMINI_API_KEY?.trim() || '';

  if (useVertex) {
    return {
      mode: project ? 'vertex-ai' : 'unconfigured',
      auth: project ? 'adc' : 'none',
      enterpriseFlag,
      vertexProjectConfigured: Boolean(project),
      vertexLocation: project ? location : null,
      model: INVESTIGATION_MODEL,
      geminiConfigured: Boolean(project),
    };
  }

  if (devApiKey) {
    return {
      mode: 'gemini-api-dev',
      auth: 'api-key-dev',
      enterpriseFlag: false,
      vertexProjectConfigured: false,
      vertexLocation: null,
      model: INVESTIGATION_MODEL,
      geminiConfigured: true,
    };
  }

  return {
    mode: 'unconfigured',
    auth: 'none',
    enterpriseFlag: false,
    vertexProjectConfigured: false,
    vertexLocation: null,
    model: INVESTIGATION_MODEL,
    geminiConfigured: false,
  };
}

export function getGeminiClient(): GoogleGenAI {
  const useVertex = isVertexEnterpriseMode();

  if (useVertex) {
    const project = process.env.GOOGLE_CLOUD_PROJECT?.trim();
    const location = process.env.GOOGLE_CLOUD_LOCATION?.trim() || 'global';

    if (!project) {
      const err = new Error(
        'GOOGLE_CLOUD_PROJECT is required when running in Vertex AI / production mode (GOOGLE_GENAI_USE_ENTERPRISE=1). Configure GOOGLE_CLOUD_PROJECT and GOOGLE_CLOUD_LOCATION on Cloud Run and ensure the service account has Vertex AI User access.'
      );
      (err as Error & { statusCode?: number }).statusCode = 503;
      throw err;
    }

    const signature = `vertex:${project}:${location}`;
    if (!cachedClient || cachedSignature !== signature) {
      // Uses Application Default Credentials (ADC) — never passes an API key in production.
      cachedClient = new GoogleGenAI({
        enterprise: true,
        project,
        location,
        httpOptions: { headers: { 'User-Agent': 'fairdeal-ai-cloudrun' } },
      });
      cachedSignature = signature;
    }
    return cachedClient;
  }

  // Local non-production preview fallback only (never reachable when NODE_ENV=production
  // or when GOOGLE_GENAI_USE_ENTERPRISE=1 is set).
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'No Vertex AI or development Gemini configuration found. For Google Cloud deployment set GOOGLE_GENAI_USE_ENTERPRISE=1, GOOGLE_CLOUD_PROJECT, and GOOGLE_CLOUD_LOCATION.'
    );
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }

  const signature = `dev-key:${apiKey.slice(-6)}`;
  if (!cachedClient || cachedSignature !== signature) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedSignature = signature;
  }
  return cachedClient;
}
