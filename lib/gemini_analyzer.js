import fs from 'fs';
import path from 'path';

const USER_AGENT = 'Dwelve-AcademicScanner/1.0 (https://dwelve.app; mailto:dwelve-app@example.com)';
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.8-flash',
  'gemini-3.5-flash',
  'gemini-flash-latest'
];
const CONTEXT_TIMEOUT_MS = 3000;
const SINGLE_GEMINI_TIMEOUT_MS = 15000;
const BATCH_GEMINI_TIMEOUT_MS = 25000;
const MODEL_COOLDOWN_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 50;

const paperAbstractCache = new Map();
const s2ReferencesCache = new Map();
const modelCooldownUntil = new Map();

export function clearModelCooldowns() {
  modelCooldownUntil.clear();
}

function getOrderedCandidateModels(preferredModel) {
  const unique = Array.from(new Set([preferredModel, ...FALLBACK_GEMINI_MODELS].filter(Boolean)));
  const now = Date.now();
  const available = [];
  const coolingDown = [];

  for (const m of unique) {
    const until = modelCooldownUntil.get(m) || 0;
    if (until > now) {
      coolingDown.push(m);
    } else {
      if (until) modelCooldownUntil.delete(m);
      available.push(m);
    }
  }

  return [...available, ...coolingDown];
}

function setBoundedCache(cache, key, value) {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = cache.keys().next().value;
    if (firstKey !== undefined) cache.delete(firstKey);
  }
  cache.set(key, value);
}

/**
 * Loads .env and .env.local from rootDir into process.env without overwriting existing vars.
 * @param {string} rootDir
 */
export function loadEnvFiles(rootDir) {
  for (const filename of ['.env', '.env.local']) {
    const filePath = path.join(rootDir, filename);
    let content;
    try {
      content = fs.readFileSync(filePath, 'utf8');
    } catch {
      continue;
    }

    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;

      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;

      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();

      if (
        (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
        (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
      ) {
        val = val.slice(1, -1);
      }

      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

/**
 * Reconstructs plain-text abstract from OpenAlex abstract_inverted_index object.
 * @param {Record<string, number[]>} invertedIndex
 * @returns {string}
 */
export function reconstructAbstract(invertedIndex) {
  if (!invertedIndex || typeof invertedIndex !== 'object' || Array.isArray(invertedIndex)) {
    return '';
  }

  const words = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (Number.isInteger(pos) && pos >= 0) {
        words[pos] = word;
      }
    }
  }

  return words.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

function normalizeDoi(doi) {
  if (!doi || typeof doi !== 'string') return '';
  return doi
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .replace(/[.,;:)\]]+$/, '')
    .trim()
    .toLowerCase();
}

function normalizeTitle(title) {
  if (!title || typeof title !== 'string') return '';
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractArxivId(paper) {
  const candidates = [paper?.doi, paper?.url];
  for (const val of candidates) {
    if (!val || typeof val !== 'string') continue;
    const arxivMatch = val.match(/arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5}|[a-z\-]+(?:\.[A-Z]{2})?\/\d{7})/i);
    if (arxivMatch) return arxivMatch[1];
    const doiArxivMatch = val.match(/10\.48550\/arXiv\.(\d{4}\.\d{4,5})/i);
    if (doiArxivMatch) return doiArxivMatch[1];
  }
  return '';
}

async function fetchJsonWithTimeout(url, options, fetchImpl) {
  const res = await fetchImpl(url, {
    ...options,
    signal: AbortSignal.timeout(CONTEXT_TIMEOUT_MS)
  });
  if (!res.ok) return null;
  return res.json();
}

async function fetchOpenAlexAbstract(paper, fetchImpl) {
  if (paper?.abstract && typeof paper.abstract === 'string' && paper.abstract.trim()) {
    return paper.abstract.trim();
  }

  const doi = normalizeDoi(paper?.doi);
  const title = (paper?.title || '').trim();
  const cacheKey = doi ? `doi:${doi}` : (title ? `title:${normalizeTitle(title)}` : '');

  if (!cacheKey) return '';
  if (paperAbstractCache.has(cacheKey)) {
    return paperAbstractCache.get(cacheKey);
  }

  let abstract = '';
  try {
    if (doi) {
      const url = `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}?select=title,abstract_inverted_index`;
      const data = await fetchJsonWithTimeout(url, { headers: { 'User-Agent': USER_AGENT } }, fetchImpl);
      abstract = reconstructAbstract(data?.abstract_inverted_index);
    }

    if (!abstract && title.length >= 4) {
      const url = `https://api.openalex.org/works?search=${encodeURIComponent(title)}&per_page=1&select=title,abstract_inverted_index`;
      const data = await fetchJsonWithTimeout(url, { headers: { 'User-Agent': USER_AGENT } }, fetchImpl);
      const first = data?.results?.[0];
      if (first) {
        abstract = reconstructAbstract(first.abstract_inverted_index);
      }
    }
  } catch {
    abstract = '';
  }

  setBoundedCache(paperAbstractCache, cacheKey, abstract);
  return abstract;
}

async function fetchOpenAlexAbstractsBatch(papers, fetchImpl) {
  const result = new Map();
  const pendingDois = [];

  for (const p of papers) {
    const doi = normalizeDoi(p?.doi);
    if (!doi) continue;
    if (p?.abstract && typeof p.abstract === 'string' && p.abstract.trim()) {
      result.set(doi, p.abstract.trim());
      continue;
    }
    const cacheKey = `doi:${doi}`;
    if (paperAbstractCache.has(cacheKey)) {
      result.set(doi, paperAbstractCache.get(cacheKey));
      continue;
    }
    if (!pendingDois.includes(doi)) {
      pendingDois.push(doi);
    }
  }

  for (let i = 0; i < pendingDois.length; i += 50) {
    const batch = pendingDois.slice(i, i + 50);
    const filterParam = batch.map(d => `doi:${d}`).join('|');
    const url = `https://api.openalex.org/works?filter=${encodeURIComponent(filterParam)}&select=doi,abstract_inverted_index&per_page=50`;

    try {
      const data = await fetchJsonWithTimeout(url, { headers: { 'User-Agent': USER_AGENT } }, fetchImpl);
      const works = Array.isArray(data?.results) ? data.results : [];
      for (const w of works) {
        const wDoi = normalizeDoi(w?.doi);
        if (!wDoi) continue;
        const abs = reconstructAbstract(w.abstract_inverted_index);
        setBoundedCache(paperAbstractCache, `doi:${wDoi}`, abs);
        result.set(wDoi, abs);
      }
    } catch {
      // best-effort enrichment
    }
  }

  return result;
}

function getSemanticScholarPaperId(paper) {
  const doi = normalizeDoi(paper?.doi);
  if (doi && !doi.startsWith('10.48550/arxiv.')) {
    return `DOI:${doi}`;
  }
  const arxivId = extractArxivId(paper);
  if (arxivId) {
    return `ARXIV:${arxivId}`;
  }
  if (doi) {
    return `DOI:${doi}`;
  }
  return '';
}

async function fetchSemanticScholarReferences(originalPaper, fetchImpl) {
  const s2Id = getSemanticScholarPaperId(originalPaper);
  if (!s2Id) return [];

  if (s2ReferencesCache.has(s2Id)) {
    return s2ReferencesCache.get(s2Id);
  }

  let refs = [];
  try {
    const url = `https://api.semanticscholar.org/graph/v1/paper/${encodeURIComponent(s2Id)}/references?fields=contexts,intents,isInfluential,citedPaper.title,citedPaper.externalIds&limit=200`;
    const data = await fetchJsonWithTimeout(url, { headers: { 'User-Agent': USER_AGENT } }, fetchImpl);
    refs = Array.isArray(data?.data) ? data.data : [];
  } catch {
    refs = [];
  }

  setBoundedCache(s2ReferencesCache, s2Id, refs);
  return refs;
}

function matchCitedReference(s2Refs, citedPaper) {
  if (!Array.isArray(s2Refs) || s2Refs.length === 0) return null;

  const citedDoi = normalizeDoi(citedPaper?.doi);
  if (citedDoi) {
    const byDoi = s2Refs.find(entry => normalizeDoi(entry?.citedPaper?.externalIds?.DOI) === citedDoi);
    if (byDoi) return byDoi;
  }

  const citedTitleNorm = normalizeTitle(citedPaper?.title);
  if (citedTitleNorm.length >= 8) {
    const exactMatch = s2Refs.find(entry => normalizeTitle(entry?.citedPaper?.title) === citedTitleNorm);
    if (exactMatch) return exactMatch;

    const prefix = citedTitleNorm.slice(0, 40);
    const fuzzyMatch = s2Refs.find(entry => {
      const candidate = normalizeTitle(entry?.citedPaper?.title);
      if (!candidate || candidate.length < 8) return false;
      return candidate.includes(prefix) || citedTitleNorm.includes(candidate.slice(0, 40));
    });
    if (fuzzyMatch) return fuzzyMatch;
  }

  return null;
}

/**
 * Best-effort retrieval of abstracts (OpenAlex) and in-text citation contexts (Semantic Scholar).
 * @param {object} originalPaper
 * @param {object} citedPaper
 * @param {typeof fetch} [fetchImpl=fetch]
 * @returns {Promise<{originalAbstract: string, citedAbstract: string, citationContexts: string[], citationIntents: string[], isInfluential: boolean|null}>}
 */
export async function fetchPaperContext(originalPaper, citedPaper, fetchImpl = fetch) {
  const [originalAbstract, citedAbstract, s2Refs] = await Promise.all([
    fetchOpenAlexAbstract(originalPaper, fetchImpl),
    fetchOpenAlexAbstract(citedPaper, fetchImpl),
    fetchSemanticScholarReferences(originalPaper, fetchImpl)
  ]);

  const matched = matchCitedReference(s2Refs, citedPaper);
  const citationContexts = Array.isArray(matched?.contexts)
    ? matched.contexts.filter(Boolean).slice(0, 5)
    : [];
  const citationIntents = Array.isArray(matched?.intents)
    ? matched.intents.filter(Boolean)
    : [];
  const isInfluential = typeof matched?.isInfluential === 'boolean' ? matched.isInfluential : null;

  return {
    originalAbstract,
    citedAbstract,
    citationContexts,
    citationIntents,
    isInfluential
  };
}

/**
 * Best-effort batch retrieval of original abstract, batch cited abstracts, and Semantic Scholar contexts.
 */
export async function fetchBatchPaperContexts(originalPaper, citedPapers, fetchImpl = fetch) {
  const [originalAbstract, s2Refs, doiAbstracts] = await Promise.all([
    fetchOpenAlexAbstract(originalPaper, fetchImpl),
    fetchSemanticScholarReferences(originalPaper, fetchImpl),
    fetchOpenAlexAbstractsBatch(citedPapers, fetchImpl)
  ]);

  const items = citedPapers.map(citedPaper => {
    const doi = normalizeDoi(citedPaper?.doi);
    const directAbs = typeof citedPaper?.abstract === 'string' ? citedPaper.abstract.trim() : '';
    const citedAbstract = directAbs || (doi ? (doiAbstracts.get(doi) || '') : '');
    const matched = matchCitedReference(s2Refs, citedPaper);
    const citationContexts = Array.isArray(matched?.contexts)
      ? matched.contexts.filter(Boolean).slice(0, 3)
      : [];
    const citationIntents = Array.isArray(matched?.intents)
      ? matched.intents.filter(Boolean)
      : [];
    const isInfluential = typeof matched?.isInfluential === 'boolean' ? matched.isInfluential : null;

    return {
      id: citedPaper.id,
      citedAbstract,
      citationContexts,
      citationIntents,
      isInfluential
    };
  });

  return {
    originalAbstract,
    items
  };
}

function truncateText(text, maxLen) {
  if (!text || typeof text !== 'string') return '';
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen).trimEnd()}...`;
}

function formatPaperBlock(label, paper) {
  const lines = [`${label}:`];
  lines.push(`- Title: ${paper?.title || 'Unknown'}`);
  if (paper?.authors) lines.push(`- Authors: ${paper.authors}`);
  if (paper?.year) lines.push(`- Year: ${paper.year}`);
  if (paper?.venue) lines.push(`- Venue: ${paper.venue}`);
  if (paper?.doi) lines.push(`- DOI: ${paper.doi}`);
  if (paper?.url) lines.push(`- URL: ${paper.url}`);
  return lines.join('\n');
}

/**
 * Builds the Gemini prompt for citation role and importance analysis.
 */
export function buildCitationPrompt(originalPaper, citedPaper, context = {}) {
  const sections = [
    'You are an expert academic literature analyst. Analyze how a cited article is used inside an original research paper.',
    '',
    formatPaperBlock('Original Paper', originalPaper),
    '',
    formatPaperBlock('Cited Article', citedPaper)
  ];

  if (context.originalAbstract) {
    sections.push('', `Original Paper Abstract:\n${context.originalAbstract}`);
  }
  if (context.citedAbstract) {
    sections.push('', `Cited Article Abstract:\n${context.citedAbstract}`);
  }
  if (Array.isArray(context.citationContexts) && context.citationContexts.length > 0) {
    sections.push('', 'Verbatim In-Text Citation Contexts from Original Paper:');
    context.citationContexts.forEach((ctx, idx) => {
      sections.push(`${idx + 1}. "${ctx}"`);
    });
  }
  if (Array.isArray(context.citationIntents) && context.citationIntents.length > 0) {
    sections.push('', `Semantic Scholar Detected Intents: ${context.citationIntents.join(', ')}`);
  }
  if (typeof context.isInfluential === 'boolean') {
    sections.push(`Semantic Scholar Influential Citation Flag: ${context.isInfluential}`);
  }

  sections.push(
    '',
    'Instructions:',
    '1. Determine the primary "role" of the cited article in the original paper (for example: "Background", "Research History", "Methodology", "Theoretical Foundation", "Dataset / Benchmark", "Supporting Evidence", "Comparison / Baseline", "Tool / Software", "Critique / Contrasting View", or another concise academic role label), and write a concise 1-2 sentence "roleExplanation".',
    '2. Score "importanceScore" as an integer from 1 to 100 indicating how important this cited article is for supporting the claims of the original paper (1 = tangential/passing mention, 100 = foundational/indispensable support for core claims), and write a concise 1-2 sentence "importanceExplanation".',
    '3. Provide calibrated integer confidence scores ("roleConfidence" and "importanceConfidence", 0 to 100) reflecting how strongly the available evidence (verbatim citation contexts, abstracts, and paper metadata) supports your assessment. If only titles/metadata are available without abstracts or citation contexts, calibrate confidence lower accordingly rather than overstating certainty.',
    '4. Return only valid JSON matching the requested schema.'
  );

  return sections.join('\n');
}

/**
 * Builds a single Gemini prompt analyzing a batch of cited articles for one original paper.
 */
export function buildBatchCitationPrompt(originalPaper, citedPapers, batchContext = {}) {
  const sections = [
    'You are an expert academic literature analyst. Analyze how each listed cited article is used inside the original research paper.',
    '',
    formatPaperBlock('Original Paper', originalPaper)
  ];

  if (batchContext.originalAbstract) {
    sections.push('', `Original Paper Abstract:\n${truncateText(batchContext.originalAbstract, 1200)}`);
  }

  const contextById = new Map((batchContext.items || []).map(item => [String(item.id), item]));
  sections.push('', 'Cited Articles to Analyze:');

  for (const cited of citedPapers) {
    const ctx = contextById.get(String(cited.id)) || {};
    sections.push('', `--- Cited Article ID: ${cited.id} ---`);
    sections.push(`- Title: ${cited.title || 'Unknown'}`);
    if (cited.authors) sections.push(`- Authors: ${cited.authors}`);
    if (cited.year) sections.push(`- Year: ${cited.year}`);
    if (cited.venue) sections.push(`- Venue: ${cited.venue}`);
    if (cited.doi) sections.push(`- DOI: ${cited.doi}`);
    if (ctx.citedAbstract) {
      sections.push(`- Abstract: ${truncateText(ctx.citedAbstract, 600)}`);
    }
    if (Array.isArray(ctx.citationContexts) && ctx.citationContexts.length > 0) {
      sections.push('- Verbatim In-Text Citation Contexts:');
      ctx.citationContexts.forEach((snippet, i) => {
        sections.push(`  ${i + 1}. "${truncateText(snippet, 350)}"`);
      });
    }
    if (Array.isArray(ctx.citationIntents) && ctx.citationIntents.length > 0) {
      sections.push(`- Semantic Scholar Intents: ${ctx.citationIntents.join(', ')}`);
    }
    if (typeof ctx.isInfluential === 'boolean') {
      sections.push(`- Influential Citation Flag: ${ctx.isInfluential}`);
    }
  }

  sections.push(
    '',
    'Instructions:',
    'For EVERY Cited Article ID listed above, return one entry in "results" with:',
    '- "id": exact numeric/string ID from "Cited Article ID".',
    '- "role": primary role in the original paper (e.g., "Background", "Research History", "Methodology", "Theoretical Foundation", "Dataset / Benchmark", "Supporting Evidence", "Comparison / Baseline", "Tool / Software", "Critique / Contrasting View", etc.).',
    '- "roleExplanation": concise 1-2 sentence explanation of the role.',
    '- "roleConfidence": calibrated integer 0-100 reflecting evidence strength.',
    '- "importanceScore": integer 1-100 indicating how important the cited article is for supporting the original paper claims.',
    '- "importanceExplanation": concise 1-2 sentence explanation of the importance score.',
    '- "importanceConfidence": calibrated integer 0-100 reflecting evidence strength (lower when only titles/metadata are available).',
    'Return only valid JSON matching the requested schema.'
  );

  return sections.join('\n');
}

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

/**
 * Parses and validates the JSON payload returned by Gemini.
 * @param {string} rawText
 */
export function parseAndValidateAnalysis(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('Gemini returned an empty response.');
  }

  let cleaned = rawText.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    throw new Error(`Failed to parse Gemini JSON response: ${err.message}`);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Gemini response JSON must be an object.');
  }

  const role = typeof parsed.role === 'string' ? parsed.role.trim() : '';
  const roleExplanation = typeof parsed.roleExplanation === 'string' ? parsed.roleExplanation.trim() : '';
  const importanceExplanation = typeof parsed.importanceExplanation === 'string' ? parsed.importanceExplanation.trim() : '';

  if (!role) {
    throw new Error('Gemini response is missing a valid "role" field.');
  }
  if (!roleExplanation || !importanceExplanation) {
    throw new Error('Gemini response is missing explanation fields.');
  }

  if (!Number.isFinite(Number(parsed.importanceScore))) {
    throw new Error('Gemini response is missing a numeric "importanceScore" field.');
  }
  if (!Number.isFinite(Number(parsed.roleConfidence)) || !Number.isFinite(Number(parsed.importanceConfidence))) {
    throw new Error('Gemini response is missing numeric confidence score fields.');
  }

  return {
    role,
    roleExplanation,
    roleConfidence: clampInt(parsed.roleConfidence, 0, 100, 50),
    importanceScore: clampInt(parsed.importanceScore, 1, 100, 50),
    importanceExplanation,
    importanceConfidence: clampInt(parsed.importanceConfidence, 0, 100, 50)
  };
}

/**
 * Parses and validates the batch JSON payload returned by Gemini.
 * @param {string} rawText
 */
export function parseAndValidateBatchAnalysis(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('Gemini returned an empty batch response.');
  }

  let cleaned = rawText.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    throw new Error(`Failed to parse Gemini batch JSON response: ${err.message}`);
  }

  const rawResults = Array.isArray(parsed) ? parsed : parsed?.results;
  if (!Array.isArray(rawResults)) {
    throw new Error('Gemini batch response JSON must contain a "results" array.');
  }

  const seenIds = new Set();
  const validated = [];

  for (const item of rawResults) {
    if (!item || typeof item !== 'object') continue;
    const rawId = item.id;
    if (rawId === undefined || rawId === null || rawId === '') continue;
    const idKey = String(rawId);
    if (seenIds.has(idKey)) continue;

    const role = typeof item.role === 'string' ? item.role.trim() : '';
    const roleExplanation = typeof item.roleExplanation === 'string' ? item.roleExplanation.trim() : '';
    const importanceExplanation = typeof item.importanceExplanation === 'string' ? item.importanceExplanation.trim() : '';

    if (!role || !roleExplanation || !importanceExplanation) continue;
    if (!Number.isFinite(Number(item.importanceScore))) continue;
    if (!Number.isFinite(Number(item.roleConfidence)) || !Number.isFinite(Number(item.importanceConfidence))) continue;

    seenIds.add(idKey);
    validated.push({
      id: typeof rawId === 'number' ? rawId : (Number.isInteger(Number(rawId)) ? Number(rawId) : rawId),
      role,
      roleExplanation,
      roleConfidence: clampInt(item.roleConfidence, 0, 100, 50),
      importanceScore: clampInt(item.importanceScore, 1, 100, 50),
      importanceExplanation,
      importanceConfidence: clampInt(item.importanceConfidence, 0, 100, 50)
    });
  }

  if (validated.length === 0) {
    throw new Error('Gemini batch response contained no valid citation analyses.');
  }

  return validated;
}

async function callGeminiWithFallback({ apiKey, preferredModel, requestBody, timeoutMs, fetchImpl }) {
  const candidateModels = getOrderedCandidateModels(preferredModel);
  const retryableStatuses = new Set([404, 429, 500, 502, 503, 504]);
  let lastError = null;

  for (let i = 0; i < candidateModels.length; i++) {
    const candidateModel = candidateModels[i];
    const hasMoreModels = i < candidateModels.length - 1;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidateModel)}:generateContent`;

    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: requestBody,
        signal: AbortSignal.timeout(timeoutMs)
      });

      if (!response.ok) {
        let apiErrorMsg = `Gemini API request failed with status ${response.status}`;
        try {
          const errBody = await response.json();
          if (errBody?.error?.message) {
            apiErrorMsg = errBody.error.message;
          }
        } catch {
          // ignore non-JSON error body
        }

        const err = new Error(apiErrorMsg);
        if (response.status === 401 || response.status === 403) {
          err.status = 401;
          err.code = 'INVALID_API_KEY';
          throw err;
        }

        err.status = 502;
        lastError = err;
        if (retryableStatuses.has(response.status)) {
          modelCooldownUntil.set(candidateModel, Date.now() + MODEL_COOLDOWN_MS);
          if (hasMoreModels) continue;
        }
        throw err;
      }

      const data = await response.json();
      const candidateText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      return { model: candidateModel, candidateText };
    } catch (err) {
      if (err.code === 'INVALID_API_KEY') {
        throw err;
      }
      modelCooldownUntil.set(candidateModel, Date.now() + MODEL_COOLDOWN_MS);
      lastError = err;
      if (hasMoreModels) {
        continue;
      }
      throw lastError;
    }
  }

  throw lastError || new Error('Failed to analyze citation with Gemini.');
}

/**
 * Analyzes a cited paper's role and importance within the original paper via Gemini API.
 */
export async function analyzeCitation({
  originalPaper,
  citedPaper,
  apiKey,
  model,
  fetchImpl = fetch,
  skipContextFetch = false
}) {
  const resolvedKey = (apiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!resolvedKey) {
    const err = new Error('Gemini API key is not configured.');
    err.code = 'MISSING_API_KEY';
    throw err;
  }

  if (!originalPaper?.title || !citedPaper?.title) {
    const err = new Error('Both originalPaper.title and citedPaper.title are required.');
    err.status = 400;
    throw err;
  }

  const resolvedModel = (model || process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();

  const context = skipContextFetch
    ? { originalAbstract: '', citedAbstract: '', citationContexts: [], citationIntents: [], isInfluential: null }
    : await fetchPaperContext(originalPaper, citedPaper, fetchImpl);

  const prompt = buildCitationPrompt(originalPaper, citedPaper, context);
  const requestBody = JSON.stringify({
    contents: [
      {
        role: 'user',
        parts: [{ text: prompt }]
      }
    ],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          role: { type: 'STRING' },
          roleExplanation: { type: 'STRING' },
          roleConfidence: { type: 'INTEGER' },
          importanceScore: { type: 'INTEGER' },
          importanceExplanation: { type: 'STRING' },
          importanceConfidence: { type: 'INTEGER' }
        },
        required: [
          'role',
          'roleExplanation',
          'roleConfidence',
          'importanceScore',
          'importanceExplanation',
          'importanceConfidence'
        ]
      }
    }
  });

  const { model: usedModel, candidateText } = await callGeminiWithFallback({
    apiKey: resolvedKey,
    preferredModel: resolvedModel,
    requestBody,
    timeoutMs: SINGLE_GEMINI_TIMEOUT_MS,
    fetchImpl
  });

  const parsed = parseAndValidateAnalysis(candidateText);

  return {
    ...parsed,
    model: usedModel,
    evidence: {
      hasOriginalAbstract: Boolean(context.originalAbstract),
      hasCitedAbstract: Boolean(context.citedAbstract),
      citationContextCount: context.citationContexts?.length || 0,
      isInfluential: context.isInfluential ?? null
    }
  };
}

/**
 * Analyzes a batch of cited papers (1-20) against one original paper in a single Gemini call.
 */
export async function analyzeCitationsBatch({
  originalPaper,
  citedPapers,
  apiKey,
  model,
  fetchImpl = fetch,
  skipContextFetch = false
}) {
  const resolvedKey = (apiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!resolvedKey) {
    const err = new Error('Gemini API key is not configured.');
    err.code = 'MISSING_API_KEY';
    throw err;
  }

  if (!originalPaper?.title || !Array.isArray(citedPapers) || citedPapers.length === 0 || citedPapers.length > 20) {
    const err = new Error('originalPaper.title and 1 to 20 citedPapers are required.');
    err.status = 400;
    throw err;
  }

  for (const item of citedPapers) {
    if (item?.id === undefined || item?.id === null || !item?.title) {
      const err = new Error('Each item in citedPapers must include an id and title.');
      err.status = 400;
      throw err;
    }
  }

  const resolvedModel = (model || process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();

  const batchContext = skipContextFetch
    ? {
        originalAbstract: '',
        items: citedPapers.map(p => ({
          id: p.id,
          citedAbstract: '',
          citationContexts: [],
          citationIntents: [],
          isInfluential: null
        }))
      }
    : await fetchBatchPaperContexts(originalPaper, citedPapers, fetchImpl);

  const prompt = buildBatchCitationPrompt(originalPaper, citedPapers, batchContext);
  const requestBody = JSON.stringify({
    contents: [
      {
        role: 'user',
        parts: [{ text: prompt }]
      }
    ],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          results: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                id: { type: 'INTEGER' },
                role: { type: 'STRING' },
                roleExplanation: { type: 'STRING' },
                roleConfidence: { type: 'INTEGER' },
                importanceScore: { type: 'INTEGER' },
                importanceExplanation: { type: 'STRING' },
                importanceConfidence: { type: 'INTEGER' }
              },
              required: [
                'id',
                'role',
                'roleExplanation',
                'roleConfidence',
                'importanceScore',
                'importanceExplanation',
                'importanceConfidence'
              ]
            }
          }
        },
        required: ['results']
      }
    }
  });

  const { model: usedModel, candidateText } = await callGeminiWithFallback({
    apiKey: resolvedKey,
    preferredModel: resolvedModel,
    requestBody,
    timeoutMs: BATCH_GEMINI_TIMEOUT_MS,
    fetchImpl
  });

  const validated = parseAndValidateBatchAnalysis(candidateText);
  const contextById = new Map((batchContext.items || []).map(item => [String(item.id), item]));

  const results = validated.map(entry => {
    const ctx = contextById.get(String(entry.id)) || {};
    return {
      ...entry,
      model: usedModel,
      evidence: {
        hasOriginalAbstract: Boolean(batchContext.originalAbstract),
        hasCitedAbstract: Boolean(ctx.citedAbstract),
        citationContextCount: ctx.citationContexts?.length || 0,
        isInfluential: ctx.isInfluential ?? null
      }
    };
  });

  return {
    model: usedModel,
    results
  };
}

