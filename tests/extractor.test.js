import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePaperInput } from '../lib/url_parser.js';
import { scanBibliography } from '../lib/extractor.js';

test('URL Parser - recognizes DOI URLs and strings', () => {
  const p1 = parsePaperInput('https://doi.org/10.1038/s41586-021-03819-2');
  assert.equal(p1.type, 'doi');
  assert.equal(p1.doi, '10.1038/s41586-021-03819-2');

  const p2 = parsePaperInput('doi:10.1371/journal.pone.0280000.');
  assert.equal(p2.type, 'doi');
  assert.equal(p2.doi, '10.1371/journal.pone.0280000');
});

test('URL Parser - recognizes arXiv URLs', () => {
  const p1 = parsePaperInput('https://arxiv.org/abs/1706.03762');
  assert.equal(p1.type, 'arxiv');
  assert.equal(p1.arxivId, '1706.03762');

  const p2 = parsePaperInput('https://ar5iv.labs.arxiv.org/html/2301.07041v2');
  assert.equal(p2.type, 'arxiv');
  assert.equal(p2.arxivId, '2301.07041');
});

test('URL Parser - recognizes PMC / PubMed URLs', () => {
  const p1 = parsePaperInput('https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7745929/');
  assert.equal(p1.type, 'pmc');
  assert.equal(p1.pmcId, 'PMC7745929');

  const p2 = parsePaperInput('https://pubmed.ncbi.nlm.nih.gov/33301246/');
  assert.equal(p2.type, 'pubmed');
  assert.equal(p2.pmid, '33301246');
});

test('Scan Bibliography - AlphaFold 2 Nature Paper (OpenAlex/DOI)', async () => {
  const res = await scanBibliography('https://doi.org/10.1038/s41586-021-03819-2');
  assert.equal(res.success, true);
  assert.ok(res.references.length > 20, `Expected > 20 references, got ${res.references.length}`);
  
  // Verify required columns in first reference
  const first = res.references[0];
  assert.ok(first.title, 'Reference must have a title');
  assert.ok(first.year, 'Reference must have a publication year');
  assert.ok('doi' in first, 'Reference must have doi field');
  assert.ok(first.authors, 'Reference must have authors');
  assert.ok(first.url, 'Reference must have a URL');
});

test('Scan Bibliography - arXiv Attention Is All You Need (Semantic Scholar/arXiv)', async () => {
  const res = await scanBibliography('https://arxiv.org/abs/1706.03762');
  assert.equal(res.success, true);
  assert.ok(res.references.length > 5, `Expected > 5 references, got ${res.references.length}`);
  
  const sample = res.references[0];
  assert.ok(sample.title);
  assert.ok(sample.authors);
  assert.ok('doi' in sample);
  assert.ok('year' in sample);
  assert.ok('url' in sample);
});
