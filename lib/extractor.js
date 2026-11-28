import * as cheerio from 'cheerio';
import { parsePaperInput } from './url_parser.js';
import { reconstructAbstract } from './gemini_analyzer.js';

const USER_AGENT = 'Dwelve-AcademicScanner/1.0 (https://dwelve.app; mailto:dwelve-app@example.com)';

/**
 * Clean up title strings (strip HTML tags, extra whitespace, trailing punctuation)
 */
export function cleanTitle(title) {
  if (!title) return '';
  return title
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Format authors list into a clean comma-separated string
 */
export function formatAuthors(authors) {
  if (!authors) return 'Unknown';
  if (typeof authors === 'string') {
    const trimmed = authors.trim().replace(/\s+/g, ' ');
    return trimmed || 'Unknown';
  }
  if (Array.isArray(authors)) {
    const list = authors.map(a => {
      if (!a) return '';
      if (typeof a === 'string') return a.trim();
      if (a.display_name) return a.display_name;
      if (a.name) return a.name;
      if (a.author?.display_name) return a.author.display_name;
      if (a.family && a.given) return `${a.given} ${a.family}`;
      if (a.family) return a.family;
      return '';
    }).filter(Boolean);
    return list.length > 0 ? list.join(', ') : 'Unknown';
  }
  return 'Unknown';
}

/**
 * Formats a clean DOI string (strips https://doi.org/ prefix and trailing punctuation)
 */
export function cleanDoi(doi) {
  if (!doi) return '';
  return doi
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .replace(/[.,;:)\]]+$/, '')
    .trim();
}

/**
 * Resolves the primary URL where the paper can be found (possibly behind a paywall)
 */
export function resolvePaperUrl(doi, directUrl, landingPageUrl) {
  if (landingPageUrl && /^https?:\/\//i.test(landingPageUrl)) {
    return landingPageUrl;
  }
  if (doi) {
    const cDoi = cleanDoi(doi);
    return `https://doi.org/${cDoi}`;
  }
  if (directUrl && /^https?:\/\//i.test(directUrl)) {
    return directUrl;
  }
  return '';
}

/**
 * Fetch referenced works in batches from OpenAlex API
 */
async function fetchOpenAlexReferences(workIds) {
  if (!workIds || workIds.length === 0) return [];
  
  const references = [];
  const batchSize = 50;
  const cleanIds = workIds.map(id => id.replace(/^https?:\/\/openalex\.org\//i, '')).filter(Boolean);

  for (let i = 0; i < cleanIds.length; i += batchSize) {
    const batch = cleanIds.slice(i, i + batchSize);
    const filterParam = `openalex:${batch.join('|')}`;
    const url = `https://api.openalex.org/works?filter=${encodeURIComponent(filterParam)}&per_page=50`;

    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT }
      });
      if (!res.ok) continue;

      const data = await res.json();
      const items = data.results || [];

      for (const item of items) {
        const title = cleanTitle(item.title || item.display_name || '');
        const year = item.publication_year ? String(item.publication_year) : '';
        const rawDoi = item.doi || (item.ids?.doi) || '';
        const doi = cleanDoi(rawDoi);
        const authors = formatAuthors(item.authorships);
        const paperUrl = resolvePaperUrl(doi, item.ids?.openalex, item.primary_location?.landing_page_url);

        references.push({
          title,
          year,
          doi,
          authors,
          url: paperUrl,
          venue: item.primary_location?.source?.display_name || '',
          abstract: reconstructAbstract(item.abstract_inverted_index),
          citationCount: item.cited_by_count || 0
        });
      }
    } catch (err) {
      console.error('Error fetching OpenAlex reference batch:', err.message);
    }
  }

  return references;
}

/**
 * Strategy 1: Fetch via OpenAlex (by DOI, OpenAlex ID, or title search)
 */
async function extractViaOpenAlex(doiOrOaId) {
  let targetUrl = '';
  if (doiOrOaId.startsWith('W') && /^W\d+$/.test(doiOrOaId)) {
    targetUrl = `https://api.openalex.org/works/${doiOrOaId}`;
  } else {
    const doi = cleanDoi(doiOrOaId);
    targetUrl = `https://api.openalex.org/works/https://doi.org/${doi}`;
  }

  try {
    const res = await fetch(targetUrl, {
      headers: { 'User-Agent': USER_AGENT }
    });

    if (!res.ok) return null;

    const work = await res.json();
    const sourcePaper = {
      title: cleanTitle(work.title || work.display_name),
      year: work.publication_year ? String(work.publication_year) : '',
      doi: cleanDoi(work.doi),
      authors: formatAuthors(work.authorships),
      venue: work.primary_location?.source?.display_name || '',
      url: resolvePaperUrl(work.doi, work.id, work.primary_location?.landing_page_url),
      abstract: reconstructAbstract(work.abstract_inverted_index),
      referencedCount: work.referenced_works?.length || 0
    };

    const references = await fetchOpenAlexReferences(work.referenced_works || []);

    return {
      source: 'OpenAlex',
      paper: sourcePaper,
      references
    };
  } catch {
    return null;
  }
}

function normalizeRefTitle(str) {
  if (!str || typeof str !== 'string') return '';
  return str
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titlesMatch(a, b) {
  const na = normalizeRefTitle(a);
  const nb = normalizeRefTitle(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 18 && nb.length >= 18 && (na.includes(nb) || nb.includes(na))) {
    return true;
  }

  const tokensA = new Set(na.split(' ').filter(Boolean));
  const tokensB = new Set(nb.split(' ').filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return false;

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection += 1;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union > 0 && (intersection / union) >= 0.8;
}

/**
 * Enriches ground-truth bibliography entries (e.g. arXiv HTML) using OpenAlex matches ONLY,
 * never adding extra unreferenced OpenAlex works (prevents upstream OpenAlex merge contamination).
 */
export function enrichReferencesWithOpenAlex(groundTruthRefs, openAlexRefs) {
  if (!Array.isArray(groundTruthRefs) || groundTruthRefs.length === 0) return [];
  if (!Array.isArray(openAlexRefs) || openAlexRefs.length === 0) return groundTruthRefs;

  const byDoi = new Map();
  for (const oaRef of openAlexRefs) {
    const d = cleanDoi(oaRef?.doi || '').toLowerCase();
    if (d && !byDoi.has(d)) {
      byDoi.set(d, oaRef);
    }
  }

  return groundTruthRefs.map(ref => {
    const refDoi = cleanDoi(ref?.doi || '').toLowerCase();
    let match = refDoi ? byDoi.get(refDoi) : null;

    if (!match) {
      match = openAlexRefs.find(oaRef => {
        if (!titlesMatch(ref?.title, oaRef?.title)) return false;
        const y1 = parseInt(ref?.year, 10);
        const y2 = parseInt(oaRef?.year, 10);
        if (!Number.isNaN(y1) && !Number.isNaN(y2) && Math.abs(y1 - y2) > 2) {
          return false;
        }
        return true;
      }) || null;
    }

    if (!match) return ref;

    const oaDoi = cleanDoi(match.doi || '');
    const mergedDoi = (!refDoi || (refDoi.startsWith('10.48550/arxiv.') && oaDoi && !oaDoi.toLowerCase().startsWith('10.48550/arxiv.')))
      ? (oaDoi || ref.doi || '')
      : (ref.doi || '');

    const hasGenericVenue = !ref.venue || /^(corr|arxiv\b)/i.test(ref.venue.trim());
    const mergedVenue = hasGenericVenue && match.venue ? match.venue : (ref.venue || match.venue || '');

    return {
      ...ref,
      doi: mergedDoi,
      url: mergedDoi ? `https://doi.org/${mergedDoi}` : (ref.url || match.url || ''),
      venue: mergedVenue,
      abstract: ref.abstract || match.abstract || '',
      authors: (!ref.authors || ref.authors === 'Unknown') ? (match.authors || 'Unknown') : ref.authors,
      year: ref.year || match.year || ''
    };
  });
}

/**
 * Strategy 1b: Search OpenAlex by paper title to resolve full citation graph
 */
export async function extractViaOpenAlexTitleSearch(title, seedMetadata = {}) {
  if (!title || title.trim().length < 4) return null;

  try {
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(title.trim())}&per_page=5`;
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT }
    });

    if (!res.ok) return null;

    const data = await res.json();
    const works = (data.results || []).filter(w => titlesMatch(w.title || w.display_name, title));
    if (works.length === 0) return null;

    // Pick matching work with referenced_works
    const work = works.find(w => w.referenced_works && w.referenced_works.length > 0) || works[0];
    if (!work || !work.referenced_works || work.referenced_works.length === 0) return null;

    const sourcePaper = {
      title: cleanTitle(work.title || work.display_name || title),
      year: work.publication_year ? String(work.publication_year) : (seedMetadata.year || ''),
      doi: cleanDoi(work.doi) || seedMetadata.doi || '',
      authors: formatAuthors(work.authorships) || seedMetadata.authors || '',
      venue: work.primary_location?.source?.display_name || seedMetadata.venue || '',
      url: resolvePaperUrl(work.doi, work.id, work.primary_location?.landing_page_url) || seedMetadata.url || '',
      abstract: reconstructAbstract(work.abstract_inverted_index),
      referencedCount: work.referenced_works?.length || 0
    };

    const references = await fetchOpenAlexReferences(work.referenced_works || []);

    return {
      source: 'OpenAlex',
      paper: sourcePaper,
      references
    };
  } catch {
    return null;
  }
}

/**
 * Fetch clean title and metadata for an arXiv paper from official arXiv API
 */
export async function fetchArxivMetadata(arxivId) {
  const cleanId = arxivId.replace(/v\d+$/, '');
  try {
    const url = `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(cleanId)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(10000)
    });

    if (!res.ok) return null;

    const xml = await res.text();
    const titleMatch = xml.match(/<entry>[\s\S]*?<title>([\s\S]*?)<\/title>/);
    const publishedMatch = xml.match(/<entry>[\s\S]*?<published>(\d{4})/);
    const authorMatches = [...xml.matchAll(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/g)];
    const authors = authorMatches.map(m => m[1].trim()).join(', ');

    if (!titleMatch) return null;

    return {
      arxivId: cleanId,
      title: cleanTitle(titleMatch[1]),
      year: publishedMatch ? publishedMatch[1] : '',
      authors: authors || 'arXiv Authors',
      venue: 'arXiv',
      doi: `10.48550/arXiv.${cleanId}`,
      url: `https://arxiv.org/abs/${cleanId}`
    };
  } catch {
    return null;
  }
}

/**
 * Strategy 2: Fetch via arXiv — prefers the authors' ground-truth arXiv HTML bibliography
 * enriched by OpenAlex matches, falling back to Semantic Scholar / OpenAlex for PDF-only papers.
 */
export async function extractViaArxiv(arxivId) {
  const cleanId = arxivId.replace(/v\d+$/, '');
  const arxivDoi = `10.48550/arXiv.${cleanId}`;

  const [meta, htmlResult, oaByDoiResult] = await Promise.all([
    fetchArxivMetadata(cleanId),
    extractViaArxivHtml(cleanId),
    extractViaOpenAlex(arxivDoi)
  ]);

  let oaResult = oaByDoiResult;
  if ((!oaResult || !oaResult.references?.length) && meta?.title) {
    oaResult = await extractViaOpenAlexTitleSearch(meta.title, meta);
  }

  // 1. Ground-truth arXiv HTML bibliography enriched with OpenAlex DOIs/venues/abstracts
  if (htmlResult && htmlResult.references?.length > 0) {
    const enrichedRefs = enrichReferencesWithOpenAlex(htmlResult.references, oaResult?.references || []);
    const basePaper = htmlResult.paper || {};
    return {
      source: oaResult?.references?.length > 0 ? 'arXiv HTML + OpenAlex' : 'arXiv Engine',
      paper: {
        title: meta?.title || basePaper.title || `arXiv:${cleanId}`,
        year: meta?.year || oaResult?.paper?.year || basePaper.year || '',
        doi: meta?.doi || arxivDoi,
        authors: meta?.authors || basePaper.authors || 'arXiv Authors',
        venue: meta?.venue || 'arXiv',
        url: meta?.url || `https://arxiv.org/abs/${cleanId}`,
        abstract: oaResult?.paper?.abstract || '',
        referencedCount: enrichedRefs.length
      },
      references: enrichedRefs
    };
  }

  // 2. Fallback for PDF-only arXiv papers: Semantic Scholar
  const s2Result = await extractViaSemanticScholar(cleanId, 'arxiv');
  if (s2Result && s2Result.references?.length > 0) {
    return s2Result;
  }

  // 3. Last fallback: OpenAlex
  if (oaResult && oaResult.references?.length > 0) {
    return oaResult;
  }

  return null;
}

/**
 * Parses LaTeXML-rendered arXiv HTML / ar5iv bibliography entries into structured references.
 */
export function parseArxivHtmlBibliography(html, cleanId) {
  const $ = cheerio.load(html);
  const paperTitle = cleanTitle($('h1.ltx_title').text().replace(/^Title:\s*/i, '') || $('title').text() || `arXiv:${cleanId}`);
  const bibItems = $('li.ltx_bibitem, .ltx_bibliography li').toArray();

  if (bibItems.length === 0) return null;

  const references = [];

  for (const item of bibItems) {
    const fullText = $(item).text().replace(/\s+/g, ' ').replace(/^\[\d+\]\s*/, '').trim();
    const doiLink = $(item).find('a[href*="doi.org"]').attr('href') || '';
    const arxivLink = $(item).find('a[href*="arxiv.org"]').attr('href') || '';
    const anyLink = $(item).find('a').first().attr('href') || '';

    const blocks = $(item)
      .find('.ltx_bibblock')
      .toArray()
      .map(b => $(b).text().replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    let authors = 'Unknown';
    let title = fullText;
    let venue = '';
    let tailText = fullText;

    if (blocks.length >= 2) {
      authors = blocks[0].replace(/[.,:\s]+$/, '').trim() || 'Unknown';
      title = blocks[1].replace(/[.,:\s]+$/, '').trim() || fullText;
      tailText = blocks.slice(2).join(' ').trim() || fullText;

      const italicVenue = $(item)
        .find('.ltx_bibblock')
        .slice(2)
        .find('.ltx_font_italic')
        .first()
        .text()
        .replace(/\s+/g, ' ')
        .replace(/[.,:\s]+$/, '')
        .trim();
      venue = italicVenue || tailText.replace(/,?\s*\b(19\d{2}|20\d{2})\b\.?$/, '').replace(/[.,:\s]+$/, '').trim();
    } else {
      const quoteMatch = fullText.match(/“([^”]+)”|"([^"]+)"|'([^']+)'/);
      if (quoteMatch) {
        title = (quoteMatch[1] || quoteMatch[2] || quoteMatch[3]).trim();
        const beforeQuote = fullText.split(quoteMatch[0])[0];
        if (beforeQuote && beforeQuote.length > 3) {
          authors = beforeQuote.replace(/[.,:\s]+$/, '').trim();
        }
      } else {
        const parts = fullText.split(/(?<=[.?!])\s+/);
        if (parts.length >= 2) {
          authors = parts[0].replace(/[.,]$/, '').trim();
          title = parts[1].replace(/[.,]$/, '').trim();
        }
      }
    }

    const doiMatch = (fullText + ' ' + doiLink).match(/\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/);
    let doi = doiMatch ? cleanDoi(doiMatch[1]) : '';

    const arxivMatch = (fullText + ' ' + arxivLink).match(/(?:arXiv:|abs\/)(\d{4}\.\d{4,5}|[a-z\-]+(?:\.[A-Z]{2})?\/\d{7})/i);
    const foundArxivId = arxivMatch ? arxivMatch[1] : '';

    if (!doi && foundArxivId) {
      doi = `10.48550/arXiv.${foundArxivId}`;
    }

    let paperUrl = '';
    if (doi && !doi.toLowerCase().startsWith('10.48550/arxiv.')) {
      paperUrl = `https://doi.org/${doi}`;
    } else if (foundArxivId) {
      paperUrl = `https://arxiv.org/abs/${foundArxivId}`;
    } else if (arxivLink && /^https?:\/\//i.test(arxivLink)) {
      paperUrl = arxivLink;
    } else if (doi) {
      paperUrl = `https://doi.org/${doi}`;
    } else if (anyLink && /^https?:\/\//i.test(anyLink)) {
      paperUrl = anyLink;
    }

    const yearMatch = tailText.match(/\b(19\d{2}|20\d{2})\b/) || fullText.match(/\b(19\d{2}|20\d{2})\b/);
    const year = yearMatch ? yearMatch[1] : '';

    references.push({
      title: cleanTitle(title),
      year,
      doi,
      authors: formatAuthors(authors),
      url: paperUrl,
      venue,
      abstract: ''
    });
  }

  return {
    source: 'arXiv Engine',
    paper: {
      title: paperTitle,
      year: '',
      doi: `10.48550/arXiv.${cleanId}`,
      authors: $('div.ltx_authors').text().replace(/\s+/g, ' ').trim() || 'arXiv Authors',
      venue: 'arXiv',
      url: `https://arxiv.org/abs/${cleanId}`,
      referencedCount: references.length
    },
    references
  };
}

/**
 * Strategy 2b: Fetch via arXiv HTML / ar5iv
 */
async function extractViaArxivHtml(arxivId) {
  const cleanId = arxivId.replace(/v\d+$/, '');
  const candidateUrls = [
    `https://arxiv.org/html/${cleanId}`,
    `https://ar5iv.labs.arxiv.org/html/${cleanId}`
  ];

  for (const url of candidateUrls) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        },
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) continue;

      const html = await res.text();
      const parsed = parseArxivHtmlBibliography(html, cleanId);
      if (parsed && parsed.references.length > 0) {
        return parsed;
      }
    } catch {
      continue;
    }
  }

  return null;
}

/**
 * Strategy 3: Fetch via Semantic Scholar
 */
async function extractViaSemanticScholar(identifier, type = 'arxiv') {
  let s2Id = '';
  if (type === 'arxiv') {
    s2Id = `ARXIV:${identifier}`;
  } else if (type === 'pmc') {
    s2Id = `PMCID:${identifier}`;
  } else if (type === 'pubmed') {
    s2Id = `PMID:${identifier}`;
  } else if (type === 'doi') {
    s2Id = `DOI:${cleanDoi(identifier)}`;
  } else {
    s2Id = identifier;
  }

  try {
    const url = `https://api.semanticscholar.org/graph/v1/paper/${encodeURIComponent(s2Id)}?fields=title,year,authors,externalIds,url,venue,citationCount,references.title,references.year,references.authors,references.externalIds,references.url,references.venue`;

    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT }
    });

    if (!res.ok) return null;

    const data = await res.json();
    const sourcePaper = {
      title: cleanTitle(data.title),
      year: data.year ? String(data.year) : '',
      doi: cleanDoi(data.externalIds?.DOI || ''),
      authors: formatAuthors(data.authors),
      venue: data.venue || '',
      url: data.externalIds?.DOI ? `https://doi.org/${cleanDoi(data.externalIds.DOI)}` : (data.url || ''),
      referencedCount: data.references?.length || 0
    };

    const references = (data.references || []).map(ref => {
      const rawDoi = ref.externalIds?.DOI || '';
      const doi = cleanDoi(rawDoi);
      let paperUrl = '';
      if (doi) {
        paperUrl = `https://doi.org/${doi}`;
      } else if (ref.externalIds?.ArXiv) {
        paperUrl = `https://arxiv.org/abs/${ref.externalIds.ArXiv}`;
      } else if (ref.url) {
        paperUrl = ref.url;
      }

      return {
        title: cleanTitle(ref.title || ''),
        year: ref.year ? String(ref.year) : '',
        doi: doi,
        authors: formatAuthors(ref.authors),
        url: paperUrl,
        venue: ref.venue || '',
        citationCount: ref.citationCount || 0
      };
    }).filter(r => r.title || r.doi);

    return {
      source: 'Semantic Scholar',
      paper: sourcePaper,
      references
    };
  } catch {
    return null;
  }
}

/**
 * Strategy 4: Fetch via CrossRef REST API
 */
async function extractViaCrossRef(doiInput) {
  const doi = cleanDoi(doiInput);
  const url = `https://api.crossref.org/works/${encodeURIComponent(doi)}`;

  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT }
    });

    if (!res.ok) return null;

    const json = await res.json();
    const item = json.message;

    const authors = formatAuthors(item.author || []);
    const year = item.issued?.['date-parts']?.[0]?.[0] || 
                 item.created?.['date-parts']?.[0]?.[0] || '';
    const title = Array.isArray(item.title) ? item.title[0] : (item.title || '');
    const journal = Array.isArray(item['container-title']) ? item['container-title'][0] : (item['container-title'] || '');

    const sourcePaper = {
      title: cleanTitle(title),
      year: year ? String(year) : '',
      doi: cleanDoi(item.DOI || doi),
      authors: authors,
      venue: journal,
      url: item.URL || `https://doi.org/${cleanDoi(item.DOI || doi)}`,
      referencedCount: item.reference?.length || item['references-count'] || 0
    };

    const rawRefs = item.reference || [];
    const references = rawRefs.map(ref => {
      const refDoi = cleanDoi(ref.DOI || '');
      let refTitle = ref['article-title'] || '';
      if (!refTitle && ref.unstructured) {
        const quoteMatch = ref.unstructured.match(/"([^"]{10,200})"/);
        if (quoteMatch) {
          refTitle = quoteMatch[1];
        } else {
          refTitle = ref.unstructured;
        }
      }

      const refYear = ref.year ? String(ref.year) : (ref.unstructured?.match(/\b(19\d{2}|20\d{2})\b/)?.[1] || '');
      let refAuthors = 'Unknown';
      if (ref.author) {
        refAuthors = ref.author;
      }

      const paperUrl = refDoi ? `https://doi.org/${refDoi}` : '';

      return {
        title: cleanTitle(refTitle),
        year: refYear,
        doi: refDoi,
        authors: formatAuthors(refAuthors),
        url: paperUrl,
        venue: ref['journal-title'] || ''
      };
    }).filter(r => r.title || r.doi);

    return {
      source: 'CrossRef',
      paper: sourcePaper,
      references
    };
  } catch {
    return null;
  }
}

/**
 * Strategy 5: Fetch via Europe PMC REST API
 */
async function extractViaEuropePmc(pmcId) {
  const cleanPmc = pmcId.toUpperCase().replace(/^PMC/, '');
  const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/PMC${cleanPmc}/references?format=json&pageSize=500`;

  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT }
    });

    if (!res.ok) return null;

    const data = await res.json();
    const refList = data.referenceList?.reference || [];

    const references = refList.map(ref => {
      const doi = cleanDoi(ref.doi || '');
      const title = cleanTitle(ref.title || ref.unparsedJournalString || '');
      const year = ref.pubYear ? String(ref.pubYear) : '';
      const authors = ref.authorString ? ref.authorString : 'Unknown';
      const paperUrl = doi ? `https://doi.org/${doi}` : (ref.id ? `https://europepmc.org/article/MED/${ref.id}` : '');

      return {
        title,
        year,
        doi,
        authors: formatAuthors(authors),
        url: paperUrl,
        venue: ref.journalTitle || ''
      };
    }).filter(r => r.title || r.doi);

    return {
      source: 'Europe PMC',
      paper: {
        title: `PMC Article PMC${cleanPmc}`,
        year: '',
        doi: '',
        authors: '',
        venue: 'PubMed Central',
        url: `https://europepmc.org/article/PMC/PMC${cleanPmc}`,
        referencedCount: references.length
      },
      references
    };
  } catch {
    return null;
  }
}

/**
 * Strategy 6: Parse Direct HTML Page (Highwire Press metadata & DOI discovery)
 */
async function extractFromHtmlPage(pageUrl) {
  try {
    const res = await fetch(pageUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      }
    });

    if (!res.ok) return null;

    const html = await res.text();
    const $ = cheerio.load(html);

    // Check for DOI in meta tags
    const metaDoi = $('meta[name="citation_doi"]').attr('content') ||
                    $('meta[name="dc.identifier"]').attr('content') ||
                    $('meta[name="prism.doi"]').attr('content') ||
                    $('meta[property="og:doi"]').attr('content');

    if (metaDoi) {
      const cleaned = cleanDoi(metaDoi);
      const oaResult = await extractViaOpenAlex(cleaned);
      if (oaResult && oaResult.references?.length > 0) return oaResult;

      const crResult = await extractViaCrossRef(cleaned);
      if (crResult && crResult.references?.length > 0) return crResult;

      const s2Result = await extractViaSemanticScholar(cleaned, 'doi');
      if (s2Result && s2Result.references?.length > 0) return s2Result;
    }

    // Check for Highwire Press citation_reference tags
    const citationRefMetas = $('meta[name="citation_reference"]').toArray();
    if (citationRefMetas.length > 0) {
      const references = [];
      for (const meta of citationRefMetas) {
        const content = $(meta).attr('content') || '';
        const refTitle = content.match(/citation_title=([^;]+)/i)?.[1] || '';
        const refAuthor = content.match(/citation_author=([^;]+)/i)?.[1] || '';
        const refYear = content.match(/citation_publication_date=([^;]+)/i)?.[1] || 
                        content.match(/citation_year=([^;]+)/i)?.[1] || '';
        const refDoi = cleanDoi(content.match(/citation_doi=([^;]+)/i)?.[1] || '');
        const refUrl = content.match(/citation_url=([^;]+)/i)?.[1] || (refDoi ? `https://doi.org/${refDoi}` : '');

        if (refTitle || refDoi) {
          references.push({
            title: cleanTitle(refTitle),
            year: refYear.match(/\b(19\d{2}|20\d{2})\b/)?.[1] || refYear.trim(),
            doi: refDoi,
            authors: formatAuthors(refAuthor),
            url: refUrl,
            venue: ''
          });
        }
      }

      if (references.length > 0) {
        const pageTitle = $('meta[name="citation_title"]').attr('content') || $('title').text() || 'Academic Paper';
        const pageAuthors = $('meta[name="citation_author"]').map((i, el) => $(el).attr('content')).get().join(', ') || 'Unknown';
        const pageYear = $('meta[name="citation_publication_date"]').attr('content') || '';

        return {
          source: 'Highwire HTML Meta',
          paper: {
            title: cleanTitle(pageTitle),
            year: pageYear.match(/\b(19\d{2}|20\d{2})\b/)?.[1] || '',
            doi: cleanDoi(metaDoi || ''),
            authors: formatAuthors(pageAuthors),
            venue: $('meta[name="citation_journal_title"]').attr('content') || '',
            url: pageUrl,
            referencedCount: references.length
          },
          references
        };
      }
    }

    // Fallback: Parse HTML reference list elements
    const refNodes = $('ol.references li, ul.references li, .ref-list li, [class*="reference-item"]').toArray();
    if (refNodes.length > 0) {
      const references = [];
      for (const node of refNodes) {
        const text = $(node).text().trim();
        const link = $(node).find('a[href*="doi.org"]').attr('href') || $(node).find('a').attr('href') || '';
        const doiMatch = (text + ' ' + link).match(/\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/);
        const doi = doiMatch ? cleanDoi(doiMatch[1]) : '';
        const yearMatch = text.match(/\b(19\d{2}|20\d{2})\b/);
        const year = yearMatch ? yearMatch[1] : '';

        references.push({
          title: cleanTitle(text),
          year,
          doi,
          authors: 'Unknown',
          url: doi ? `https://doi.org/${doi}` : link,
          venue: ''
        });
      }

      if (references.length > 0) {
        return {
          source: 'HTML Bibliography',
          paper: {
            title: cleanTitle($('title').text() || 'Academic Paper'),
            year: '',
            doi: cleanDoi(metaDoi || ''),
            authors: 'Unknown',
            venue: '',
            url: pageUrl,
            referencedCount: references.length
          },
          references
        };
      }
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Main Orchestrator: Scans the bibliography for any input URL or identifier
 * @param {string} inputUrl 
 * @returns {Promise<object>}
 */
export async function scanBibliography(inputUrl) {
  const parsed = parsePaperInput(inputUrl);

  let result = null;

  // Strategy Execution Flow
  if (parsed.type === 'arxiv') {
    result = await extractViaArxiv(parsed.arxivId);
  } else if (parsed.type === 'pmc') {
    // 1. Europe PMC
    result = await extractViaEuropePmc(parsed.pmcId);
    // 2. Semantic Scholar
    if (!result || result.references.length === 0) {
      result = await extractViaSemanticScholar(parsed.pmcId, 'pmc');
    }
  } else if (parsed.type === 'pubmed') {
    // 1. Semantic Scholar / Europe PMC
    result = await extractViaSemanticScholar(parsed.pmid, 'pubmed');
    if (!result || result.references.length === 0) {
      result = await extractViaEuropePmc(parsed.pmid);
    }
  } else if (parsed.type === 'openalex') {
    result = await extractViaOpenAlex(parsed.openAlexId);
  } else if (parsed.type === 'doi') {
    // 1. OpenAlex (Highest resolution quality)
    result = await extractViaOpenAlex(parsed.doi);

    // 2. CrossRef
    if (!result || result.references.length === 0) {
      result = await extractViaCrossRef(parsed.doi);
    }

    // 3. Semantic Scholar
    if (!result || result.references.length === 0) {
      result = await extractViaSemanticScholar(parsed.doi, 'doi');
    }
  } else if (parsed.type === 'web_url') {
    result = await extractFromHtmlPage(parsed.cleanUrl);
  }

  // Generic fallback: Try HTML scraper on any web URL
  if ((!result || result.references.length === 0) && /^https?:\/\//i.test(parsed.cleanUrl)) {
    const htmlResult = await extractFromHtmlPage(parsed.cleanUrl);
    if (htmlResult && htmlResult.references.length > 0) {
      result = htmlResult;
    }
  }

  if (!result || !result.references || result.references.length === 0) {
    throw new Error('Unable to resolve paper or extract bibliography from the provided URL. Please check that the paper URL is valid and publicly accessible.');
  }

  // Deduplicate and ensure exact required 5 columns
  const seen = new Set();
  const deduplicatedReferences = [];

  for (const ref of result.references) {
    const key = (ref.doi ? ref.doi.toLowerCase() : ref.title.toLowerCase().slice(0, 60));
    if (!key || seen.has(key)) continue;
    seen.add(key);

    deduplicatedReferences.push({
      title: ref.title || 'Untitled Reference',
      year: ref.year || '',
      doi: ref.doi || '',
      authors: ref.authors || 'Unknown',
      url: ref.url || (ref.doi ? `https://doi.org/${ref.doi}` : ''),
      venue: ref.venue || '',
      abstract: ref.abstract || ''
    });
  }

  return {
    success: true,
    engine: result.source,
    inputUrl: parsed.cleanUrl,
    paper: result.paper || {
      title: 'Academic Paper',
      year: '',
      doi: parsed.doi || '',
      authors: '',
      venue: '',
      url: parsed.cleanUrl,
      referencedCount: deduplicatedReferences.length
    },
    totalReferences: deduplicatedReferences.length,
    references: deduplicatedReferences
  };
}
