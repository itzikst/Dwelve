/**
 * Dwelve — Academic Citation & DOI Mining Engine
 * Frontend Client Application
 */

(function () {
  'use strict';

  // State
  let appState = {
    rawData: null,
    paper: null,
    references: [],
    filteredReferences: [],
    activeFilter: 'all', // 'all' | 'hasDoi' | 'noDoi'
    searchQuery: '',
    sortColumn: 'index',
    sortAscending: true,
    isScanning: false
  };

  // DOM Elements
  const elements = {
    // Theme & Header
    themeToggle: document.getElementById('themeToggle'),
    themeIconSun: document.getElementById('themeIconSun'),
    themeIconMoon: document.getElementById('themeIconMoon'),
    apiStatus: document.getElementById('apiStatus'),

    // Tabs
    tabUrl: document.getElementById('tabUrl'),
    tabText: document.getElementById('tabText'),
    urlPane: document.getElementById('urlPane'),
    textPane: document.getElementById('textPane'),

    // Forms & Inputs
    scanForm: document.getElementById('scanForm'),
    urlInput: document.getElementById('urlInput'),
    clearUrlBtn: document.getElementById('clearUrlBtn'),
    scanBtn: document.getElementById('scanBtn'),
    textForm: document.getElementById('textForm'),
    textInput: document.getElementById('textInput'),
    extractTextBtn: document.getElementById('extractTextBtn'),
    presetChips: document.querySelectorAll('.chip'),

    // Alerts & Loading
    errorAlert: document.getElementById('errorAlert'),
    errorTitle: document.getElementById('errorTitle'),
    errorMessage: document.getElementById('errorMessage'),
    dismissErrorBtn: document.getElementById('dismissErrorBtn'),
    loadingState: document.getElementById('loadingState'),

    // Results Dashboard
    resultsSection: document.getElementById('resultsSection'),
    resEngine: document.getElementById('resEngine'),
    resVenue: document.getElementById('resVenue'),
    resYear: document.getElementById('resYear'),
    resSourceLink: document.getElementById('resSourceLink'),
    resPaperTitle: document.getElementById('resPaperTitle'),
    resPaperAuthors: document.getElementById('resPaperAuthors'),
    resPaperDoiBlock: document.getElementById('resPaperDoiBlock'),
    resPaperDoi: document.getElementById('resPaperDoi'),
    copySourceDoiBtn: document.getElementById('copySourceDoiBtn'),

    // Stats
    statTotalRefs: document.getElementById('statTotalRefs'),
    statResolvedDois: document.getElementById('statResolvedDois'),
    statDoiCoverage: document.getElementById('statDoiCoverage'),
    statYearRange: document.getElementById('statYearRange'),

    // Toolbar & Filter
    tableFilterInput: document.getElementById('tableFilterInput'),
    clearFilterBtn: document.getElementById('clearFilterBtn'),
    filterPills: document.querySelectorAll('.pill'),
    pillCountAll: document.getElementById('pillCountAll'),
    pillCountDoi: document.getElementById('pillCountDoi'),
    pillCountNoDoi: document.getElementById('pillCountNoDoi'),
    copyAllDoisBtn: document.getElementById('copyAllDoisBtn'),
    exportDropdownBtn: document.getElementById('exportDropdownBtn'),
    exportMenu: document.getElementById('exportMenu'),

    // Table
    referencesTable: document.getElementById('referencesTable'),
    referencesTbody: document.getElementById('referencesTbody'),
    tableEmptyState: document.getElementById('tableEmptyState'),
    visibleRowCount: document.getElementById('visibleRowCount'),
    totalRowCount: document.getElementById('totalRowCount'),

    // Toast
    toast: document.getElementById('toast'),
    toastMessage: document.getElementById('toastMessage')
  };

  // =========================================================================
  // Initialization & Theme
  // =========================================================================

  function init() {
    initTheme();
    setupEventListeners();
    checkHealth();
  }

  function initTheme() {
    const saved = localStorage.getItem('dwelve_theme') || 'dark';
    if (saved === 'light') {
      document.body.classList.remove('dark-theme');
      document.body.classList.add('light-theme');
      elements.themeIconSun.classList.add('hidden');
      elements.themeIconMoon.classList.remove('hidden');
    }
  }

  function toggleTheme() {
    const isLight = document.body.classList.contains('light-theme');
    if (isLight) {
      document.body.classList.remove('light-theme');
      document.body.classList.add('dark-theme');
      elements.themeIconSun.classList.remove('hidden');
      elements.themeIconMoon.classList.add('hidden');
      localStorage.setItem('dwelve_theme', 'dark');
    } else {
      document.body.classList.remove('dark-theme');
      document.body.classList.add('light-theme');
      elements.themeIconSun.classList.add('hidden');
      elements.themeIconMoon.classList.remove('hidden');
      localStorage.setItem('dwelve_theme', 'light');
    }
  }

  async function checkHealth() {
    try {
      const res = await fetch('/api/health');
      if (res.ok) {
        elements.apiStatus.classList.remove('offline');
      }
    } catch {
      elements.apiStatus.title = 'Backend Offline';
      elements.apiStatus.querySelector('.status-dot').style.backgroundColor = '#ef4444';
      elements.apiStatus.querySelector('.status-label').textContent = 'Connecting...';
    }
  }

  // =========================================================================
  // Event Listeners
  // =========================================================================

  function setupEventListeners() {
    // Theme toggle
    elements.themeToggle.addEventListener('click', toggleTheme);

    // Tabs
    elements.tabUrl.addEventListener('click', () => switchTab('urlPane'));
    elements.tabText.addEventListener('click', () => switchTab('textPane'));

    // Input clears
    elements.urlInput.addEventListener('input', (e) => {
      elements.clearUrlBtn.classList.toggle('hidden', !e.target.value);
    });
    elements.clearUrlBtn.addEventListener('click', () => {
      elements.urlInput.value = '';
      elements.clearUrlBtn.classList.add('hidden');
      elements.urlInput.focus();
    });

    // Forms
    elements.scanForm.addEventListener('submit', handleUrlScan);
    elements.textForm.addEventListener('submit', handleTextExtract);

    // Presets
    elements.presetChips.forEach(chip => {
      chip.addEventListener('click', () => {
        const sample = chip.dataset.sample;
        if (sample) {
          switchTab('urlPane');
          elements.urlInput.value = sample;
          elements.clearUrlBtn.classList.remove('hidden');
          handleUrlScan(new Event('submit'));
        }
      });
    });

    // Error dismiss
    elements.dismissErrorBtn.addEventListener('click', hideError);

    // Copy seed paper DOI
    elements.copySourceDoiBtn.addEventListener('click', () => {
      const doi = elements.resPaperDoi.textContent.trim();
      if (doi) copyToClipboard(doi, `DOI copied: ${doi}`);
    });

    // Table search & filter
    elements.tableFilterInput.addEventListener('input', (e) => {
      appState.searchQuery = e.target.value.trim().toLowerCase();
      elements.clearFilterBtn.classList.toggle('hidden', !appState.searchQuery);
      applyFilterAndRender();
    });

    elements.clearFilterBtn.addEventListener('click', () => {
      elements.tableFilterInput.value = '';
      elements.clearFilterBtn.classList.add('hidden');
      appState.searchQuery = '';
      applyFilterAndRender();
    });

    // Filter pills
    elements.filterPills.forEach(pill => {
      pill.addEventListener('click', () => {
        elements.filterPills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        appState.activeFilter = pill.dataset.filter;
        applyFilterAndRender();
      });
    });

    // Table sorting
    document.querySelectorAll('.data-table th.sortable').forEach(th => {
      th.addEventListener('click', () => {
        const col = th.dataset.sort;
        if (appState.sortColumn === col) {
          appState.sortAscending = !appState.sortAscending;
        } else {
          appState.sortColumn = col;
          appState.sortAscending = true;
        }
        updateSortIndicators();
        applyFilterAndRender();
      });
    });

    // Copy all DOIs
    elements.copyAllDoisBtn.addEventListener('click', copyAllResolvedDois);

    // Export dropdown toggle
    elements.exportDropdownBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      elements.exportMenu.classList.toggle('hidden');
    });

    document.addEventListener('click', () => {
      elements.exportMenu.classList.add('hidden');
    });

    // Export items
    elements.exportMenu.querySelectorAll('.menu-item').forEach(item => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const type = item.dataset.export;
        handleExport(type);
        elements.exportMenu.classList.add('hidden');
      });
    });
  }

  function switchTab(tabId) {
    elements.tabUrl.classList.toggle('active', tabId === 'urlPane');
    elements.tabText.classList.toggle('active', tabId === 'textPane');
    elements.urlPane.classList.toggle('active', tabId === 'urlPane');
    elements.textPane.classList.toggle('active', tabId === 'textPane');
  }

  // =========================================================================
  // Scanning & API Requests
  // =========================================================================

  async function handleUrlScan(e) {
    if (e && e.preventDefault) e.preventDefault();
    const url = elements.urlInput.value.trim();
    if (!url || appState.isScanning) return;

    startLoading('Scanning paper bibliography & resolving DOIs...');

    try {
      const response = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url })
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Failed to extract bibliography from this paper.');
      }

      displayResults(data);
    } catch (err) {
      showError('Extraction Failed', err.message);
    } finally {
      stopLoading();
    }
  }

  async function handleTextExtract(e) {
    if (e && e.preventDefault) e.preventDefault();
    const text = elements.textInput.value.trim();
    if (!text || appState.isScanning) return;

    startLoading('Parsing DOIs from text & querying metadata...');

    try {
      const response = await fetch('/api/extract-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text })
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || 'No valid DOIs could be parsed from the text.');
      }

      displayResults(data);
    } catch (err) {
      showError('Text Parsing Error', err.message);
    } finally {
      stopLoading();
    }
  }

  // =========================================================================
  // Loading & Error States
  // =========================================================================

  function startLoading(message) {
    appState.isScanning = true;
    hideError();
    elements.resultsSection.classList.add('hidden');
    elements.loadingState.classList.remove('hidden');

    elements.scanBtn.disabled = true;
    elements.extractTextBtn.disabled = true;
    elements.scanBtn.querySelector('.btn-spinner').classList.remove('hidden');
    elements.scanBtn.querySelector('.btn-arrow').classList.add('hidden');
    elements.extractTextBtn.querySelector('.btn-spinner').classList.remove('hidden');
  }

  function stopLoading() {
    appState.isScanning = false;
    elements.loadingState.classList.add('hidden');

    elements.scanBtn.disabled = false;
    elements.extractTextBtn.disabled = false;
    elements.scanBtn.querySelector('.btn-spinner').classList.add('hidden');
    elements.scanBtn.querySelector('.btn-arrow').classList.remove('hidden');
    elements.extractTextBtn.querySelector('.btn-spinner').classList.add('hidden');
  }

  function showError(title, message) {
    elements.errorTitle.textContent = title;
    elements.errorMessage.textContent = message;
    elements.errorAlert.classList.remove('hidden');
    elements.resultsSection.classList.add('hidden');
  }

  function hideError() {
    elements.errorAlert.classList.add('hidden');
  }

  // =========================================================================
  // Results Display & Stats
  // =========================================================================

  function displayResults(data) {
    appState.rawData = data;
    appState.paper = data.paper || {};
    appState.references = (data.references || []).map((ref, idx) => ({
      ...ref,
      originalIndex: idx + 1
    }));
    appState.activeFilter = 'all';
    appState.searchQuery = '';
    elements.tableFilterInput.value = '';
    elements.clearFilterBtn.classList.add('hidden');

    // Populate Seed Paper Details
    elements.resEngine.textContent = data.engine || 'Dwelve Scanner';
    elements.resVenue.textContent = appState.paper.venue || 'Academic Journal';
    elements.resVenue.style.display = appState.paper.venue ? 'inline-block' : 'none';
    elements.resYear.textContent = appState.paper.year || 'N/A';
    elements.resYear.style.display = appState.paper.year ? 'inline-block' : 'none';

    elements.resPaperTitle.textContent = appState.paper.title || 'Academic Paper';
    elements.resPaperAuthors.textContent = appState.paper.authors || 'Authors information unavailable';

    if (appState.paper.doi) {
      elements.resPaperDoiBlock.style.display = 'flex';
      elements.resPaperDoi.textContent = appState.paper.doi;
    } else {
      elements.resPaperDoiBlock.style.display = 'none';
    }

    if (appState.paper.url) {
      elements.resSourceLink.href = appState.paper.url;
      elements.resSourceLink.classList.remove('hidden');
    } else {
      elements.resSourceLink.classList.add('hidden');
    }

    // Calculate Analytics
    const total = appState.references.length;
    const withDoi = appState.references.filter(r => r.doi && r.doi.trim().length > 0).length;
    const noDoi = total - withDoi;
    const coverage = total > 0 ? Math.round((withDoi / total) * 100) : 0;

    const years = appState.references
      .map(r => parseInt(r.year, 10))
      .filter(y => !isNaN(y) && y > 1800 && y <= new Date().getFullYear());

    let yearRangeText = '—';
    if (years.length > 0) {
      const minYear = Math.min(...years);
      const maxYear = Math.max(...years);
      yearRangeText = minYear === maxYear ? `${minYear}` : `${minYear} – ${maxYear}`;
    }

    elements.statTotalRefs.textContent = total;
    elements.statResolvedDois.textContent = withDoi;
    elements.statDoiCoverage.textContent = `${coverage}%`;
    elements.statYearRange.textContent = yearRangeText;

    // Filter pill counters
    elements.pillCountAll.textContent = total;
    elements.pillCountDoi.textContent = withDoi;
    elements.pillCountNoDoi.textContent = noDoi;
    elements.filterPills.forEach(p => p.classList.toggle('active', p.dataset.filter === 'all'));

    // Render Table
    applyFilterAndRender();

    elements.resultsSection.classList.remove('hidden');
    elements.resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // =========================================================================
  // Table Filtering & Sorting
  // =========================================================================

  function applyFilterAndRender() {
    let filtered = [...appState.references];

    // 1. Status Filter
    if (appState.activeFilter === 'hasDoi') {
      filtered = filtered.filter(r => r.doi && r.doi.trim().length > 0);
    } else if (appState.activeFilter === 'noDoi') {
      filtered = filtered.filter(r => !r.doi || r.doi.trim().length === 0);
    }

    // 2. Search Query Filter
    if (appState.searchQuery) {
      const q = appState.searchQuery;
      filtered = filtered.filter(r => {
        return (
          (r.title && r.title.toLowerCase().includes(q)) ||
          (r.authors && r.authors.toLowerCase().includes(q)) ||
          (r.venue && r.venue.toLowerCase().includes(q)) ||
          (r.doi && r.doi.toLowerCase().includes(q)) ||
          (r.year && r.year.includes(q))
        );
      });
    }

    // 3. Sorting
    filtered.sort((a, b) => {
      let valA = a[appState.sortColumn] || '';
      let valB = b[appState.sortColumn] || '';

      if (appState.sortColumn === 'index') {
        valA = a.originalIndex || 0;
        valB = b.originalIndex || 0;
        return appState.sortAscending ? valA - valB : valB - valA;
      }

      if (appState.sortColumn === 'year') {
        valA = parseInt(valA, 10) || 0;
        valB = parseInt(valB, 10) || 0;
        return appState.sortAscending ? valA - valB : valB - valA;
      }

      const strA = String(valA).toLowerCase();
      const strB = String(valB).toLowerCase();
      const cmp = strA.localeCompare(strB);
      return appState.sortAscending ? cmp : -cmp;
    });

    appState.filteredReferences = filtered;
    renderTableRows(filtered);
  }

  function updateSortIndicators() {
    document.querySelectorAll('.data-table th.sortable').forEach(th => {
      const indicator = th.querySelector('.sort-indicator');
      if (th.dataset.sort === appState.sortColumn) {
        indicator.textContent = appState.sortAscending ? ' ▲' : ' ▼';
        th.style.color = 'var(--brand-primary)';
      } else {
        indicator.textContent = '';
        th.style.color = '';
      }
    });
  }

  function renderTableRows(items) {
    elements.referencesTbody.innerHTML = '';
    elements.visibleRowCount.textContent = items.length;
    elements.totalRowCount.textContent = appState.references.length;

    if (items.length === 0) {
      elements.tableEmptyState.classList.remove('hidden');
      return;
    }

    elements.tableEmptyState.classList.add('hidden');

    const fragment = document.createDocumentFragment();

    items.forEach((ref, idx) => {
      const tr = document.createElement('tr');

      const hasDoi = Boolean(ref.doi && ref.doi.trim().length > 0);
      const doiLink = hasDoi ? `https://doi.org/${encodeURIComponent(ref.doi)}` : '';
      const paperLink = ref.url || doiLink;

      tr.innerHTML = `
        <td class="col-index">${ref.originalIndex || idx + 1}</td>
        <td class="col-title">
          ${paperLink ? `<a href="${paperLink}" target="_blank" rel="noopener noreferrer" class="ref-title-link">${escapeHtml(ref.title)}</a>` : `<span>${escapeHtml(ref.title)}</span>`}
          ${ref.venue ? `<span class="ref-venue">${escapeHtml(ref.venue)}</span>` : ''}
        </td>
        <td class="col-authors">${escapeHtml(ref.authors || 'Unknown')}</td>
        <td class="col-year">${escapeHtml(ref.year || '—')}</td>
        <td class="col-doi">
          ${hasDoi ? `
            <a href="${doiLink}" target="_blank" rel="noopener noreferrer" class="doi-pill has-doi" title="${ref.doi}">
              <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2" fill="none">
                <circle cx="12" cy="12" r="10"></circle>
                <path d="M8 12h8"></path>
                <path d="M12 8v8"></path>
              </svg>
              ${escapeHtml(ref.doi)}
            </a>
          ` : `
            <span class="doi-pill no-doi">
              <span>No DOI</span>
            </span>
          `}
        </td>
        <td class="col-actions">
          <div class="table-row-actions">
            ${hasDoi ? `
              <button class="table-icon-btn copy-doi-btn" data-doi="${escapeHtml(ref.doi)}" title="Copy DOI">
                <svg viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="2" fill="none">
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                </svg>
              </button>
            ` : `
              <button class="table-icon-btn find-doi-btn" data-title="${escapeHtml(ref.title)}" data-idx="${ref.originalIndex}" title="Search Crossref for DOI">
                <svg viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="2" fill="none">
                  <circle cx="11" cy="11" r="8"></circle>
                  <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                </svg>
              </button>
            `}
          </div>
        </td>
      `;

      fragment.appendChild(tr);
    });

    elements.referencesTbody.appendChild(fragment);

    // Bind action buttons in table rows
    elements.referencesTbody.querySelectorAll('.copy-doi-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const doi = btn.dataset.doi;
        if (doi) copyToClipboard(doi, `DOI copied: ${doi}`);
      });
    });

    elements.referencesTbody.querySelectorAll('.find-doi-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const title = btn.dataset.title;
        const idx = parseInt(btn.dataset.idx, 10);
        if (title) await lookupMissingDoi(title, idx, btn);
      });
    });
  }

  // =========================================================================
  // Missing DOI Resolution
  // =========================================================================

  async function lookupMissingDoi(title, originalIndex, btnElement) {
    btnElement.innerHTML = `<div class="btn-spinner" style="width:12px;height:12px;border-width:1.5px;"></div>`;
    btnElement.disabled = true;

    try {
      const res = await fetch(`/api/lookup-doi?title=${encodeURIComponent(title)}`);
      const data = await res.json();

      if (res.ok && data.success && data.match?.doi) {
        const foundDoi = data.match.doi;
        // Update in data array
        const item = appState.references.find(r => r.originalIndex === originalIndex);
        if (item) {
          item.doi = foundDoi;
          if (!item.url) item.url = `https://doi.org/${foundDoi}`;
        }

        showToast(`Found DOI: ${foundDoi}`);
        displayResults({
          ...appState.rawData,
          references: appState.references
        });
      } else {
        showToast('No matching DOI found in registry', true);
        btnElement.innerHTML = `✕`;
      }
    } catch {
      showToast('Lookup failed', true);
      btnElement.innerHTML = `✕`;
    }
  }

  // =========================================================================
  // Export Handlers
  // =========================================================================

  function copyAllResolvedDois() {
    const dois = appState.references
      .map(r => r.doi ? r.doi.trim() : '')
      .filter(Boolean);

    if (dois.length === 0) {
      showToast('No DOIs to copy', true);
      return;
    }

    const text = dois.join('\n');
    copyToClipboard(text, `Copied ${dois.length} DOIs to clipboard`);
  }

  function handleExport(format) {
    const items = appState.filteredReferences.length > 0 ? appState.filteredReferences : appState.references;
    if (!items || items.length === 0) {
      showToast('No references to export', true);
      return;
    }

    const seedTitle = (appState.paper?.title || 'Dwelve_References').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);

    if (format === 'bibtex') {
      const bibtex = generateBibTeX(items);
      downloadFile(`${seedTitle}_citations.bib`, bibtex, 'text/plain');
      showToast('Exported BibTeX file');
    } else if (format === 'csv') {
      const csv = generateCSV(items);
      downloadFile(`${seedTitle}_citations.csv`, csv, 'text/csv;charset=utf-8;');
      showToast('Exported CSV file');
    } else if (format === 'ris') {
      const ris = generateRIS(items);
      downloadFile(`${seedTitle}_citations.ris`, ris, 'application/x-research-info-systems');
      showToast('Exported RIS file');
    } else if (format === 'json') {
      const json = JSON.stringify({
        sourcePaper: appState.paper,
        totalReferences: items.length,
        references: items
      }, null, 2);
      downloadFile(`${seedTitle}_citations.json`, json, 'application/json');
      showToast('Exported JSON file');
    } else if (format === 'doi-txt') {
      const dois = items.map(r => r.doi).filter(Boolean).join('\n');
      downloadFile(`${seedTitle}_dois.txt`, dois, 'text/plain');
      showToast('Exported DOI list');
    }
  }

  function generateBibTeX(items) {
    return items.map((r, i) => {
      const citeKey = `ref_${r.year || 'nd'}_${(r.authors?.split(',')[0] || 'work').replace(/\s+/g, '')}_${i + 1}`;
      return `@article{${citeKey},\n` +
        `  title = {${r.title || 'Untitled'}},\n` +
        `  author = {${r.authors || 'Unknown'}},\n` +
        `  year = {${r.year || ''}},\n` +
        `  journal = {${r.venue || ''}},\n` +
        `  doi = {${r.doi || ''}},\n` +
        `  url = {${r.url || (r.doi ? `https://doi.org/${r.doi}` : '')}}\n` +
        `}`;
    }).join('\n\n');
  }

  function generateCSV(items) {
    const headers = ['#', 'Title', 'Authors', 'Year', 'DOI', 'URL', 'Venue'];
    const rows = items.map((r, idx) => [
      r.originalIndex || idx + 1,
      `"${(r.title || '').replace(/"/g, '""')}"`,
      `"${(r.authors || '').replace(/"/g, '""')}"`,
      r.year || '',
      `"${(r.doi || '').replace(/"/g, '""')}"`,
      `"${(r.url || '').replace(/"/g, '""')}"`,
      `"${(r.venue || '').replace(/"/g, '""')}"`
    ]);

    return [headers.join(','), ...rows.map(row => row.join(','))].join('\n');
  }

  function generateRIS(items) {
    return items.map(r => {
      let ris = 'TY  - JOUR\n';
      if (r.title) ris += `TI  - ${r.title}\n`;
      if (r.authors) {
        const list = r.authors.split(', ');
        list.forEach(a => { ris += `AU  - ${a}\n`; });
      }
      if (r.year) ris += `PY  - ${r.year}\n`;
      if (r.venue) ris += `JO  - ${r.venue}\n`;
      if (r.doi) ris += `DO  - ${r.doi}\n`;
      if (r.url) ris += `UR  - ${r.url}\n`;
      ris += 'ER  - \n';
      return ris;
    }).join('\n');
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
  }

  // =========================================================================
  // Utilities & Toast
  // =========================================================================

  function copyToClipboard(text, message = 'Copied to clipboard!') {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        showToast(message);
      }).catch(() => {
        fallbackCopy(text, message);
      });
    } else {
      fallbackCopy(text, message);
    }
  }

  function fallbackCopy(text, message) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand('copy');
      showToast(message);
    } catch {
      showToast('Could not copy to clipboard', true);
    }
    document.body.removeChild(textarea);
  }

  let toastTimer = null;
  function showToast(message, isError = false) {
    if (toastTimer) clearTimeout(toastTimer);
    elements.toastMessage.textContent = message;
    elements.toast.classList.remove('hidden');

    if (isError) {
      elements.toast.querySelector('.toast-icon').textContent = '✕';
      elements.toast.querySelector('.toast-icon').style.backgroundColor = '#ef4444';
    } else {
      elements.toast.querySelector('.toast-icon').textContent = '✓';
      elements.toast.querySelector('.toast-icon').style.backgroundColor = 'var(--brand-primary)';
    }

    toastTimer = setTimeout(() => {
      elements.toast.classList.add('hidden');
    }, 3000);
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // Boot Application
  document.addEventListener('DOMContentLoaded', init);
})();
