import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { extractDoisFromText, enrichDois, lookupDoiByTitle } from '../lib/text_parser.js';

describe('Text Parser & DOI Extraction', () => {
  test('Extracts unique DOIs from arbitrary text with mixed prefixes', () => {
    const sampleText = `
      Here is a citation [1] https://doi.org/10.1038/s41586-021-03819-2 and another
      mention doi:10.1126/science.1225829. Also repeated 10.1038/s41586-021-03819-2.
      And arXiv with DOI 10.48550/arXiv.1706.03762.
    `;

    const dois = extractDoisFromText(sampleText);
    assert.strictEqual(dois.length, 3);
    assert.ok(dois.includes('10.1038/s41586-021-03819-2'));
    assert.ok(dois.includes('10.1126/science.1225829'));
    assert.ok(dois.includes('10.48550/arXiv.1706.03762'));
  });

  test('Enriches extracted DOIs with titles and authors via OpenAlex/Crossref', async () => {
    const dois = ['10.1038/s41586-021-03819-2'];
    const enriched = await enrichDois(dois);

    assert.ok(enriched.length > 0);
    const alphaFold = enriched[0];
    assert.strictEqual(alphaFold.doi, '10.1038/s41586-021-03819-2');
    assert.ok(alphaFold.title.toLowerCase().includes('alphafold'));
    assert.ok(alphaFold.authors.length > 0);
  });

  test('Looks up matching DOI for a paper title in Crossref', async () => {
    const result = await lookupDoiByTitle('Attention Is All You Need Vaswani');
    assert.ok(result);
    assert.ok(result.doi.length > 0);
    assert.ok(result.title.toLowerCase().includes('attention is all you need'));
  });
});
