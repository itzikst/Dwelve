import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { scanBibliography } from './lib/extractor.js';
import { extractDoisFromText, enrichDois, lookupDoiByTitle } from './lib/text_parser.js';
import { loadEnvFiles, analyzeCitation, analyzeCitationsBatch } from './lib/gemini_analyzer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

loadEnvFiles(__dirname);

function isGeminiConfigured() {
  if (!process.env.GEMINI_API_KEY && !process.env.GOOGLE_API_KEY) {
    loadEnvFiles(__dirname);
  }
  return Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
}

const app = express();
const PORT = process.env.PORT || 8085;

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Serve static assets from public/
app.use(express.static(path.join(__dirname, 'public')));

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'healthy',
    app: 'Dwelve',
    geminiConfigured: isGeminiConfigured(),
    timestamp: new Date().toISOString()
  });
});

// API 1: Scan bibliography of an academic paper URL / DOI / arXiv
app.all('/api/scan', async (req, res) => {
  const url = (req.body?.url || req.query?.url || '').trim();

  if (!url) {
    return res.status(400).json({
      success: false,
      error: 'Paper URL or identifier is required (e.g. https://doi.org/... or https://arxiv.org/abs/...)'
    });
  }

  try {
    const result = await scanBibliography(url);
    res.json(result);
  } catch (err) {
    console.error(`[Scan Error] ${url}:`, err.message);
    res.status(422).json({
      success: false,
      error: err.message || 'Failed to scan paper bibliography.'
    });
  }
});

// API 2: Extract and enrich DOIs from raw text or reference list
app.post('/api/extract-text', async (req, res) => {
  const text = (req.body?.text || '').trim();

  if (!text) {
    return res.status(400).json({
      success: false,
      error: 'Text or reference content is required.'
    });
  }

  try {
    const dois = extractDoisFromText(text);

    if (dois.length === 0) {
      return res.status(422).json({
        success: false,
        error: 'No valid DOIs (e.g. 10.xxxx/...) found in the provided text. You can try searching by paper URL instead.'
      });
    }

    const references = await enrichDois(dois);

    res.json({
      success: true,
      engine: 'Raw Text DOI Extractor',
      inputSummary: `Extracted ${dois.length} DOIs from raw text`,
      paper: {
        title: `Text Extraction Batch (${dois.length} DOIs)`,
        year: new Date().getFullYear().toString(),
        doi: '',
        authors: 'User Provided References',
        venue: 'Batch Extractor',
        url: '',
        referencedCount: references.length
      },
      totalReferences: references.length,
      references
    });
  } catch (err) {
    console.error('[Text Extract Error]:', err.message);
    res.status(500).json({
      success: false,
      error: 'Failed to process text DOIs: ' + err.message
    });
  }
});

// API 3: Lookup DOI for a citation without DOI
app.get('/api/lookup-doi', async (req, res) => {
  const query = (req.query?.query || req.query?.title || '').trim();

  if (!query) {
    return res.status(400).json({ success: false, error: 'Query parameter is required.' });
  }

  try {
    const match = await lookupDoiByTitle(query);
    if (!match) {
      return res.status(404).json({ success: false, error: 'No matching DOI found for this citation title.' });
    }
    res.json({ success: true, match });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Lookup failed: ' + err.message });
  }
});

// API 4: Analyze cited paper role and importance using system-configured Gemini API
app.post('/api/analyze-citation', async (req, res) => {
  const { originalPaper, citedPaper } = req.body || {};

  if (!originalPaper?.title || !citedPaper?.title) {
    return res.status(400).json({
      success: false,
      error: 'Both originalPaper.title and citedPaper.title are required.'
    });
  }

  isGeminiConfigured();

  try {
    const analysis = await analyzeCitation({
      originalPaper,
      citedPaper
    });
    res.json({ success: true, analysis });
  } catch (err) {
    console.error('[Gemini Analyze Error]:', err.message);
    if (err.code === 'MISSING_API_KEY') {
      return res.status(503).json({
        success: false,
        code: 'SERVICE_UNCONFIGURED',
        error: 'Gemini citation analysis is not configured on the server. Set GEMINI_API_KEY in the server environment or .env file.'
      });
    }
    res.status(err.status || 502).json({
      success: false,
      code: err.code || 'ANALYSIS_FAILED',
      error: err.message || 'Failed to analyze citation with Gemini.'
    });
  }
});

// API 5: Batch analyze multiple cited papers (1-20) against one original paper
app.post('/api/analyze-citations-batch', async (req, res) => {
  const { originalPaper, citedPapers } = req.body || {};

  if (!originalPaper?.title || !Array.isArray(citedPapers) || citedPapers.length === 0 || citedPapers.length > 20) {
    return res.status(400).json({
      success: false,
      error: 'originalPaper.title and 1 to 20 citedPapers entries are required.'
    });
  }

  for (const item of citedPapers) {
    if (item?.id === undefined || item?.id === null || !item?.title) {
      return res.status(400).json({
        success: false,
        error: 'Each item in citedPapers must include an id and title.'
      });
    }
  }

  isGeminiConfigured();

  try {
    const out = await analyzeCitationsBatch({
      originalPaper,
      citedPapers
    });
    res.json({ success: true, model: out.model, results: out.results });
  } catch (err) {
    console.error('[Gemini Batch Analyze Error]:', err.message);
    if (err.code === 'MISSING_API_KEY') {
      return res.status(503).json({
        success: false,
        code: 'SERVICE_UNCONFIGURED',
        error: 'Gemini citation analysis is not configured on the server. Set GEMINI_API_KEY in the server environment or .env file.'
      });
    }
    res.status(err.status || 502).json({
      success: false,
      code: err.code || 'ANALYSIS_FAILED',
      error: err.message || 'Failed to batch-analyze citations with Gemini.'
    });
  }
});

// Catch-all for SPA fallback to index.html
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Dwelve server listening on http://localhost:${PORT}`);
});
