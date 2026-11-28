import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseArxivHtmlBibliography,
  enrichReferencesWithOpenAlex
} from '../lib/extractor.js';

test('parseArxivHtmlBibliography - parses ltx_bibblock entries cleanly including middle initials and arXiv IDs', () => {
  const sampleHtml = `
    <html>
      <head><title>Attention Is All You Need</title></head>
      <body>
        <h1 class="ltx_title">Attention Is All You Need</h1>
        <div class="ltx_authors">Ashish Vaswani, Noam Shazeer</div>
        <ul class="ltx_bibliography">
          <li id="bib.bib1" class="ltx_bibitem">
            <span class="ltx_tag ltx_role_refnum ltx_tag_bibitem">[1]</span>
            <span class="ltx_bibblock">Jimmy Lei Ba, Jamie Ryan Kiros, and Geoffrey E Hinton.</span>
            <span class="ltx_bibblock">Layer normalization.</span>
            <span class="ltx_bibblock"><span class="ltx_text ltx_font_italic">arXiv preprint arXiv:1607.06450</span>, 2016.</span>
          </li>
          <li id="bib.bib3" class="ltx_bibitem">
            <span class="ltx_tag ltx_role_refnum ltx_tag_bibitem">[3]</span>
            <span class="ltx_bibblock">Denny Britz, Anna Goldie, Minh-Thang Luong, and Quoc V. Le.</span>
            <span class="ltx_bibblock">Massive exploration of neural machine translation architectures.</span>
            <span class="ltx_bibblock"><span class="ltx_text ltx_font_italic">CoRR</span>, abs/1703.03906, 2017.</span>
          </li>
        </ul>
      </body>
    </html>
  `;

  const parsed = parseArxivHtmlBibliography(sampleHtml, '1706.03762');
  assert.equal(parsed.paper.title, 'Attention Is All You Need');
  assert.equal(parsed.references.length, 2);

  assert.equal(parsed.references[0].authors, 'Jimmy Lei Ba, Jamie Ryan Kiros, and Geoffrey E Hinton');
  assert.equal(parsed.references[0].title, 'Layer normalization');
  assert.equal(parsed.references[0].year, '2016');
  assert.equal(parsed.references[0].doi, '10.48550/arXiv.1607.06450');
  assert.equal(parsed.references[0].url, 'https://arxiv.org/abs/1607.06450');

  assert.equal(parsed.references[1].authors, 'Denny Britz, Anna Goldie, Minh-Thang Luong, and Quoc V. Le');
  assert.equal(parsed.references[1].title, 'Massive exploration of neural machine translation architectures');
  assert.equal(parsed.references[1].year, '2017');
  assert.equal(parsed.references[1].doi, '10.48550/arXiv.1703.03906');
  assert.equal(parsed.references[1].url, 'https://arxiv.org/abs/1703.03906');
});

test('enrichReferencesWithOpenAlex - enriches matches and strictly excludes unrelated OpenAlex papers', () => {
  const groundTruth = [
    {
      title: 'Deep Residual Learning for Image Recognition',
      year: '2016',
      doi: '',
      authors: 'Kaiming He, Xiangyu Zhang, Shaoqing Ren, Jian Sun',
      url: '',
      venue: 'CoRR',
      abstract: ''
    },
    {
      title: 'Layer normalization',
      year: '2016',
      doi: '10.48550/arXiv.1607.06450',
      authors: 'Jimmy Lei Ba, Jamie Ryan Kiros, Geoffrey E Hinton',
      url: 'https://arxiv.org/abs/1607.06450',
      venue: 'arXiv preprint arXiv:1607.06450',
      abstract: ''
    }
  ];

  const openAlexContaminated = [
    {
      title: 'Deep Residual Learning for Image Recognition',
      year: '2016',
      doi: '10.1109/cvpr.2016.90',
      authors: 'Kaiming He, Xiangyu Zhang, Shaoqing Ren, Jian Sun',
      url: 'https://doi.org/10.1109/cvpr.2016.90',
      venue: 'CVPR',
      abstract: 'Residual learning framework for deep networks.'
    },
    {
      title: 'The origins and the future of microfluidics',
      year: '2006',
      doi: '10.1038/nature05058',
      authors: 'George M. Whitesides',
      url: 'https://doi.org/10.1038/nature05058',
      venue: 'Nature',
      abstract: 'Microfluidics chemistry and biology.'
    },
    {
      title: 'Microfluidics: Fluid physics at the nanoliter scale',
      year: '2005',
      doi: '10.1103/revmodphys.77.977',
      authors: 'Todd M. Squires, Stephen R. Quake',
      url: 'https://doi.org/10.1103/revmodphys.77.977',
      venue: 'Reviews of Modern Physics',
      abstract: 'Fluid physics.'
    }
  ];

  const enriched = enrichReferencesWithOpenAlex(groundTruth, openAlexContaminated);
  assert.equal(enriched.length, 2);
  assert.equal(enriched[0].doi, '10.1109/cvpr.2016.90');
  assert.equal(enriched[0].venue, 'CVPR');
  assert.equal(enriched[0].abstract, 'Residual learning framework for deep networks.');
  assert.equal(enriched[1].title, 'Layer normalization');
  assert.ok(!enriched.some(r => r.title.toLowerCase().includes('microfluidics')));
});

