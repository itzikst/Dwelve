import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  loadEnvFiles,
  reconstructAbstract,
  parseAndValidateAnalysis,
  analyzeCitation,
  analyzeCitationsBatch,
  clearModelCooldowns
} from '../lib/gemini_analyzer.js';

test.beforeEach(() => {
  clearModelCooldowns();
});

test('loadEnvFiles - loads GEMINI_API_KEY from .env without overwriting existing process.env', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dwelve-env-test-'));
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevModel = process.env.GEMINI_MODEL;

  try {
    fs.writeFileSync(
      path.join(tmpDir, '.env'),
      '# comment\nGEMINI_API_KEY="from-dotenv-key"\nGEMINI_MODEL=gemini-3.5-flash-lite\n',
      'utf8'
    );

    delete process.env.GEMINI_API_KEY;
    process.env.GEMINI_MODEL = 'existing-model';

    loadEnvFiles(tmpDir);

    assert.equal(process.env.GEMINI_API_KEY, 'from-dotenv-key');
    assert.equal(process.env.GEMINI_MODEL, 'existing-model');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    if (prevModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prevModel;
  }
});

test('reconstructAbstract - rebuilds word order from OpenAlex inverted index', () => {
  const inverted = {
    Attention: [0],
    mechanisms: [1],
    improve: [2, 5],
    sequence: [3],
    modeling: [4],
    accuracy: [6]
  };
  assert.equal(
    reconstructAbstract(inverted),
    'Attention mechanisms improve sequence modeling improve accuracy'
  );
  assert.equal(reconstructAbstract(null), '');
  assert.equal(reconstructAbstract({}), '');
});

test('parseAndValidateAnalysis - parses fenced JSON and clamps scores', () => {
  const raw = '```json\n' + JSON.stringify({
    role: 'Methodology',
    roleExplanation: 'Provides the transformer architecture used by the paper.',
    roleConfidence: 115,
    importanceScore: 0,
    importanceExplanation: 'Core methodological building block.',
    importanceConfidence: -12
  }) + '\n```';

  const parsed = parseAndValidateAnalysis(raw);
  assert.equal(parsed.role, 'Methodology');
  assert.equal(parsed.roleConfidence, 100);
  assert.equal(parsed.importanceScore, 1);
  assert.equal(parsed.importanceConfidence, 0);
});

test('parseAndValidateAnalysis - throws on missing fields or invalid JSON', () => {
  assert.throws(() => parseAndValidateAnalysis('not json'), /Failed to parse/);
  assert.throws(
    () => parseAndValidateAnalysis(JSON.stringify({ role: 'Background' })),
    /missing/
  );
});

test('analyzeCitation - rejects with MISSING_API_KEY when no key is available', async () => {
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevGoogle = process.env.GOOGLE_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;

  try {
    await assert.rejects(
      () =>
        analyzeCitation({
          originalPaper: { title: 'Original Paper' },
          citedPaper: { title: 'Cited Paper' },
          skipContextFetch: true
        }),
      err => err.code === 'MISSING_API_KEY'
    );
  } finally {
    if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
    if (prevGoogle !== undefined) process.env.GOOGLE_API_KEY = prevGoogle;
  }
});

test('analyzeCitation - calls Gemini with x-goog-api-key, enriches context, and returns structured result', async () => {
  let capturedGeminiRequest = null;

  const mockFetch = async (url, options = {}) => {
    if (url.startsWith('https://api.openalex.org/works/https://doi.org/10.1000%2Forig')) {
      return new Response(
        JSON.stringify({
          title: 'Original Paper',
          abstract_inverted_index: { We: [0], build: [1], upon: [2], prior: [3], 'transformers.': [4] }
        }),
        { status: 200 }
      );
    }
    if (url.startsWith('https://api.openalex.org/works/https://doi.org/10.1000%2Fcited')) {
      return new Response(
        JSON.stringify({
          title: 'Cited Paper',
          abstract_inverted_index: { Introducing: [0], the: [1], transformer: [2], 'layer.': [3] }
        }),
        { status: 200 }
      );
    }
    if (url.startsWith('https://api.semanticscholar.org/graph/v1/paper/')) {
      return new Response(
        JSON.stringify({
          data: [
            {
              contexts: ['Following Vaswani et al., we adopt multi-head self-attention.'],
              intents: ['methodology'],
              isInfluential: true,
              citedPaper: {
                title: 'Cited Paper',
                externalIds: { DOI: '10.1000/cited' }
              }
            }
          ]
        }),
        { status: 200 }
      );
    }
    if (url.startsWith('https://generativelanguage.googleapis.com/v1beta/models/')) {
      capturedGeminiRequest = { url, options };
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      role: 'Methodology',
                      roleExplanation: 'The original paper adopts its multi-head self-attention mechanism.',
                      roleConfidence: 93,
                      importanceScore: 88,
                      importanceExplanation: 'Provides the core architectural mechanism underlying the paper claims.',
                      importanceConfidence: 90
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200 }
      );
    }
    return new Response('{}', { status: 404 });
  };

  const result = await analyzeCitation({
    originalPaper: { title: 'Original Paper', doi: '10.1000/orig', year: '2024' },
    citedPaper: { title: 'Cited Paper', doi: '10.1000/cited', year: '2017' },
    apiKey: 'test-key-123',
    model: 'gemini-3.5-flash-lite',
    fetchImpl: mockFetch
  });

  assert.ok(capturedGeminiRequest, 'Expected Gemini endpoint to be called');
  assert.equal(
    capturedGeminiRequest.url,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent'
  );
  assert.equal(capturedGeminiRequest.options.method, 'POST');
  assert.equal(capturedGeminiRequest.options.headers['x-goog-api-key'], 'test-key-123');

  const reqBody = JSON.parse(capturedGeminiRequest.options.body);
  assert.equal(reqBody.generationConfig.responseMimeType, 'application/json');
  assert.ok(reqBody.generationConfig.responseSchema.required.includes('importanceScore'));
  assert.ok(reqBody.contents[0].parts[0].text.includes('multi-head self-attention'));

  assert.equal(result.role, 'Methodology');
  assert.equal(result.roleConfidence, 93);
  assert.equal(result.importanceScore, 88);
  assert.equal(result.importanceConfidence, 90);
  assert.equal(result.model, 'gemini-3.5-flash-lite');
  assert.deepEqual(result.evidence, {
    hasOriginalAbstract: true,
    hasCitedAbstract: true,
    citationContextCount: 1,
    isInfluential: true
  });
});

test('analyzeCitation - cools down 503 model and skips it on subsequent call', async () => {
  const calledUrls = [];

  const mockFetch = async url => {
    calledUrls.push(url);
    if (url.includes('gemini-3.5-flash-lite:generateContent')) {
      return new Response(
        JSON.stringify({ error: { message: 'This model is currently experiencing high demand.' } }),
        { status: 503 }
      );
    }
    if (url.includes('gemini-flash-lite-latest:generateContent')) {
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      role: 'Background',
                      roleExplanation: 'Establishes prior work on attention-based sequence models.',
                      roleConfidence: 82,
                      importanceScore: 76,
                      importanceExplanation: 'Key precursor motivation for the proposed architecture.',
                      importanceConfidence: 80
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200 }
      );
    }
    return new Response('{}', { status: 404 });
  };

  const first = await analyzeCitation({
    originalPaper: { title: 'Attention Is All You Need' },
    citedPaper: { title: 'Neural Machine Translation by Jointly Learning to Align and Translate' },
    apiKey: 'test-key-123',
    model: 'gemini-3.5-flash-lite',
    skipContextFetch: true,
    fetchImpl: mockFetch
  });

  assert.equal(calledUrls.length, 2);
  assert.ok(calledUrls[0].includes('gemini-3.5-flash-lite:generateContent'));
  assert.ok(calledUrls[1].includes('gemini-flash-lite-latest:generateContent'));
  assert.equal(first.model, 'gemini-flash-lite-latest');

  // Second call should skip cooled-down gemini-3.5-flash-lite and hit gemini-flash-lite-latest directly
  const second = await analyzeCitation({
    originalPaper: { title: 'Attention Is All You Need' },
    citedPaper: { title: 'Sequence to Sequence Learning with Neural Networks' },
    apiKey: 'test-key-123',
    model: 'gemini-3.5-flash-lite',
    skipContextFetch: true,
    fetchImpl: mockFetch
  });

  assert.equal(calledUrls.length, 3);
  assert.ok(calledUrls[2].includes('gemini-flash-lite-latest:generateContent'));
  assert.equal(second.model, 'gemini-flash-lite-latest');
});

test('analyzeCitationsBatch - batches multiple cited papers in one Gemini request', async () => {
  let geminiCallCount = 0;

  const mockFetch = async url => {
    if (url.startsWith('https://api.openalex.org/works/https://doi.org/10.1000%2Forig-b')) {
      return new Response(
        JSON.stringify({
          title: 'Original Paper',
          abstract_inverted_index: { Original: [0], 'abstract.': [1] }
        }),
        { status: 200 }
      );
    }
    if (url.startsWith('https://api.openalex.org/works?filter=')) {
      return new Response(
        JSON.stringify({
          results: [
            {
              doi: 'https://doi.org/10.1000/c1',
              abstract_inverted_index: { First: [0], 'abstract.': [1] }
            }
          ]
        }),
        { status: 200 }
      );
    }
    if (url.startsWith('https://api.semanticscholar.org/graph/v1/paper/')) {
      return new Response(
        JSON.stringify({
          data: [
            {
              contexts: ['We build on [1] for alignment.'],
              intents: ['background'],
              isInfluential: true,
              citedPaper: { title: 'Cited One', externalIds: { DOI: '10.1000/c1' } }
            }
          ]
        }),
        { status: 200 }
      );
    }
    if (url.includes('gemini-3.5-flash-lite:generateContent')) {
      geminiCallCount += 1;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      results: [
                        {
                          id: 1,
                          role: 'Background',
                          roleExplanation: 'Introduces alignment motivation.',
                          roleConfidence: 91,
                          importanceScore: 84,
                          importanceExplanation: 'Key foundation for attention.',
                          importanceConfidence: 89
                        },
                        {
                          id: 2,
                          role: 'Comparison / Baseline',
                          roleExplanation: 'Used as a baseline system.',
                          roleConfidence: 72,
                          importanceScore: 60,
                          importanceExplanation: 'Provides empirical comparison.',
                          importanceConfidence: 70
                        }
                      ]
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200 }
      );
    }
    return new Response('{}', { status: 404 });
  };

  const out = await analyzeCitationsBatch({
    originalPaper: { title: 'Original Paper', doi: '10.1000/orig-b' },
    citedPapers: [
      { id: 1, title: 'Cited One', doi: '10.1000/c1' },
      { id: 2, title: 'Cited Two', doi: '10.1000/c2', abstract: 'Preloaded abstract' }
    ],
    apiKey: 'test-key-123',
    model: 'gemini-3.5-flash-lite',
    fetchImpl: mockFetch
  });

  assert.equal(geminiCallCount, 1);
  assert.equal(out.model, 'gemini-3.5-flash-lite');
  assert.equal(out.results.length, 2);
  assert.equal(out.results[0].id, 1);
  assert.equal(out.results[0].role, 'Background');
  assert.equal(out.results[0].importanceScore, 84);
  assert.deepEqual(out.results[0].evidence, {
    hasOriginalAbstract: true,
    hasCitedAbstract: true,
    citationContextCount: 1,
    isInfluential: true
  });
  assert.equal(out.results[1].id, 2);
  assert.equal(out.results[1].evidence.hasCitedAbstract, true);
});
