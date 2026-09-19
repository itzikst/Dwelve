import { cleanDoi, cleanTitle, formatAuthors, resolvePaperUrl } from './extractor.js';

const USER_AGENT = 'Dwelve-AcademicScanner/1.0 (https://dwelve.app; mailto:dwelve-app@example.com)';
const DOI_REGEX_GLOBAL = /\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/g;

/**
 * Extracts all unique DOIs from a block of raw text or reference list
 * @param {string} text 
 * @returns {string[]} array of clean unique DOIs
 */
export function extractDoisFromText(text) {
  if (!text || typeof text !== 'string') return [];

  const matches = text.match(DOI_REGEX_GLOBAL) || [];
  const uniqueDois = new Set();

  for (const raw of matches) {
    const cleaned = cleanDoi(raw);
    if (cleaned && cleaned.length > 5 && cleaned.includes('/')) {
      uniqueDois.add(cleaned);
    }
  }

  return Array.from(uniqueDois);
}

/**
 * Resolves a list of DOIs into rich paper metadata using OpenAlex and Crossref
 * @param {string[]} dois 
 * @returns {Promise<Array>}
 */
export async function enrichDois(dois) {
  if (!dois || dois.length === 0) return [];

  const results = [];
  const missingDois = [];

  // 1. Batch lookup in OpenAlex (50 at a time)
  const batchSize = 50;
  for (let i = 0; i < dois.length; i += batchSize) {
    const batch = dois.slice(i, i + batchSize);
    const filterParam = batch.map(d => `doi:${d}`).join('|');
    const url = `https://api.openalex.org/works?filter=${encodeURIComponent(filterParam)}&per_page=50`;

    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT }
      });

      if (res.ok) {
        const data = await res.json();
        const foundWorks = data.results || [];
        const foundDoiSet = new Set();

        for (const item of foundWorks) {
          const rawDoi = item.doi || (item.ids?.doi) || '';
          const doi = cleanDoi(rawDoi);
          if (doi) foundDoiSet.add(doi.toLowerCase());

          results.push({
            title: cleanTitle(item.title || item.display_name || 'Untitled Work'),
            year: item.publication_year ? String(item.publication_year) : '',
            doi: doi || '',
            authors: formatAuthors(item.authorships),
            url: resolvePaperUrl(doi, item.ids?.openalex, item.primary_location?.landing_page_url),
            venue: item.primary_location?.source?.display_name || '',
            citationCount: item.cited_by_count || 0
          });
        }

        // Keep track of DOIs that OpenAlex didn't find
        for (const d of batch) {
          if (!foundDoiSet.has(d.toLowerCase())) {
            missingDois.push(d);
          }
        }
      } else {
        missingDois.push(...batch);
      }
    } catch {
      missingDois.push(...batch);
    }
  }

  // 2. Fallback to Crossref for any missing DOIs
  for (const d of missingDois) {
    try {
      const crUrl = `https://api.crossref.org/works/${encodeURIComponent(d)}`;
      const crRes = await fetch(crUrl, {
        headers: { 'User-Agent': USER_AGENT }
      });

      if (crRes.ok) {
        const crData = await crRes.json();
        const item = crData.message;

        const title = Array.isArray(item.title) ? item.title[0] : (item.title || 'Untitled Work');
        const journal = Array.isArray(item['container-title']) ? item['container-title'][0] : (item['container-title'] || '');
        const year = item.issued?.['date-parts']?.[0]?.[0] || 
                     item.created?.['date-parts']?.[0]?.[0] || '';

        results.push({
          title: cleanTitle(title),
          year: year ? String(year) : '',
          doi: cleanDoi(item.DOI || d),
          authors: formatAuthors(item.author || []),
          url: item.URL || `https://doi.org/${cleanDoi(item.DOI || d)}`,
          venue: journal || '',
          citationCount: 0
        });
      } else {
        // Fallback placeholder with DOI link
        results.push({
          title: `Work (${d})`,
          year: '',
          doi: d,
          authors: 'Unknown',
          url: `https://doi.org/${d}`,
          venue: '',
          citationCount: 0
        });
      }
    } catch {
      results.push({
        title: `Work (${d})`,
        year: '',
        doi: d,
        authors: 'Unknown',
        url: `https://doi.org/${d}`,
        venue: '',
        citationCount: 0
      });
    }
  }

  return results;
}

/**
 * Searches Crossref / OpenAlex for a paper title to find its matching DOI
 * @param {string} query 
 * @returns {Promise<object|null>}
 */
export async function lookupDoiByTitle(query) {
  if (!query || query.trim().length < 4) return null;

  try {
    const url = `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(query.trim())}&rows=3`;
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT }
    });

    if (res.ok) {
      const data = await res.json();
      const items = data.message?.items || [];
      if (items.length > 0) {
        const best = items[0];
        const title = Array.isArray(best.title) ? best.title[0] : (best.title || '');
        const journal = Array.isArray(best['container-title']) ? best['container-title'][0] : (best['container-title'] || '');
        const year = best.issued?.['date-parts']?.[0]?.[0] || '';

        return {
          doi: cleanDoi(best.DOI || ''),
          title: cleanTitle(title),
          authors: formatAuthors(best.author || []),
          year: year ? String(year) : '',
          venue: journal || '',
          url: `https://doi.org/${cleanDoi(best.DOI || '')}`,
          score: best.score || 0
        };
      }
    }
  } catch {
    return null;
  }

  return null;
}
