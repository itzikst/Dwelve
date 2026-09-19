import * as cheerio from 'cheerio';

function cleanDoi(doi) {
  if (!doi) return '';
  return doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/[.,;:)\]]+$/, '').trim();
}

async function testArxivParsing() {
  const arxivId = '1706.03762';
  const res = await fetch(`https://arxiv.org/html/${arxivId}`, {
    headers: { 'User-Agent': 'Mozilla/5.0' }
  });
  const html = await res.text();
  const $ = cheerio.load(html);

  const paperTitle = $('h1.ltx_title').text().replace(/^Title:\s*/i, '').trim() || 'arXiv Paper';
  const bibItems = $('li.ltx_bibitem').toArray();
  console.log(`Found ${bibItems.length} references on arXiv HTML`);

  const references = [];

  for (const item of bibItems) {
    const text = $(item).text().replace(/\s+/g, ' ').replace(/^\[\d+\]\s*/, '').trim();
    
    // Check for DOI link
    const doiLink = $(item).find('a[href*="doi.org"]').attr('href') || '';
    const doiMatch = (text + ' ' + doiLink).match(/\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/);
    const doi = doiMatch ? cleanDoi(doiMatch[1]) : '';

    // Check for URL
    let paperUrl = '';
    const arxivLink = $(item).find('a[href*="arxiv.org"]').attr('href');
    if (doi) {
      paperUrl = `https://doi.org/${doi}`;
    } else if (arxivLink) {
      paperUrl = arxivLink;
    } else {
      const anyLink = $(item).find('a').first().attr('href');
      if (anyLink && /^https?:\/\//i.test(anyLink)) {
        paperUrl = anyLink;
      }
    }

    // Extract year
    const yearMatch = text.match(/\b(19\d{2}|20\d{2})\b/);
    const year = yearMatch ? yearMatch[1] : '';

    // Extract title & authors
    // Patterns in LaTeX bibliographies:
    // Format 1: "Authors. Title. In Venue, Year."
    // Format 2: "Authors (Year). Title. Venue."
    // Format 3: "Authors. Title. arXiv preprint..."
    let authors = 'Unknown';
    let title = text;

    const parts = text.split(/(?<=[.?!])\s+/);
    if (parts.length >= 2) {
      authors = parts[0].replace(/[.,]$/, '').trim();
      title = parts[1].replace(/[.,]$/, '').trim();
    }

    // If title has quotes, use content inside quotes
    const quoteMatch = text.match(/“([^”]+)”|"([^"]+)"|'([^']+)'/);
    if (quoteMatch) {
      title = (quoteMatch[1] || quoteMatch[2] || quoteMatch[3]).trim();
    }

    references.push({
      title,
      year,
      doi,
      authors,
      url: paperUrl || (doi ? `https://doi.org/${doi}` : '')
    });
  }

  console.log('Sample parsed 3 references:');
  console.log(references.slice(0, 3));
}

testArxivParsing();
