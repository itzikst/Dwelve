/**
 * URL and Identifier Parser for Academic Papers
 */

// Regex patterns for identifier extraction
const DOI_REGEX = /\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/;
const ARXIV_REGEX = /(?:arxiv\.org\/(?:abs|pdf|html)\/|ar5iv\.labs\.arxiv\.org\/html\/|arXiv:)(\d{4}\.\d{4,5}(?:v\d+)?|[a-z\-]+(?:\.[A-Z]{2})?\/\d{7})/i;
const PMC_REGEX = /(?:ncbi\.nlm\.nih\.gov\/pmc\/articles\/|europepmc\.org\/article\/PMC\/|PMC)(PMC\d+)/i;
const PUBMED_REGEX = /(?:pubmed\.ncbi\.nlm\.nih\.gov\/|pubmed\/)(\d{5,9})/i;
const OPENALEX_REGEX = /openalex\.org\/(W\d+)/i;

/**
 * Parses any academic paper URL or identifier string into a normalized structure
 * @param {string} input 
 * @returns {object} { raw, type, doi, arxivId, pmcId, pmid, openAlexId, cleanUrl }
 */
export function parsePaperInput(input) {
  if (!input || typeof input !== 'string') {
    throw new Error('Input URL or paper identifier is required');
  }

  const trimmed = input.trim();
  const result = {
    raw: trimmed,
    type: 'unknown',
    doi: null,
    arxivId: null,
    pmcId: null,
    pmid: null,
    openAlexId: null,
    cleanUrl: trimmed
  };

  // 1. Check for arXiv
  const arxivMatch = trimmed.match(ARXIV_REGEX);
  if (arxivMatch) {
    result.type = 'arxiv';
    result.arxivId = arxivMatch[1].replace(/v\d+$/, ''); // Strip version for search
    result.cleanUrl = `https://arxiv.org/abs/${arxivMatch[1]}`;
    return result;
  }

  // 2. Check for PubMed Central (PMC)
  const pmcMatch = trimmed.match(PMC_REGEX);
  if (pmcMatch) {
    result.type = 'pmc';
    result.pmcId = pmcMatch[1].toUpperCase();
    result.cleanUrl = `https://www.ncbi.nlm.nih.gov/pmc/articles/${result.pmcId}/`;
    return result;
  }

  // 3. Check for PubMed ID (PMID)
  const pmidMatch = trimmed.match(PUBMED_REGEX);
  if (pmidMatch) {
    result.type = 'pubmed';
    result.pmid = pmidMatch[1];
    result.cleanUrl = `https://pubmed.ncbi.nlm.nih.gov/${result.pmid}/`;
    return result;
  }

  // 4. Check for OpenAlex ID
  const oaMatch = trimmed.match(OPENALEX_REGEX);
  if (oaMatch) {
    result.type = 'openalex';
    result.openAlexId = oaMatch[1];
    result.cleanUrl = `https://openalex.org/${result.openAlexId}`;
    return result;
  }

  // 5. Check for DOI in URL or raw DOI string
  const doiMatch = trimmed.match(DOI_REGEX);
  if (doiMatch) {
    result.type = 'doi';
    // Clean trailing punctuation that might get caught in URLs
    result.doi = doiMatch[1].replace(/[.,;:)\]]+$/, '');
    result.cleanUrl = `https://doi.org/${result.doi}`;
    return result;
  }

  // 6. Generic Web URL
  if (/^https?:\/\//i.test(trimmed)) {
    result.type = 'web_url';
    return result;
  }

  return result;
}
