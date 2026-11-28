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
    isScanning: false,
    scanGeneration: 0,
    analysisCache: new Map(),
    expandedRowIndex: null,
    geminiServerConfigured: false,
    isBatchAnalyzing: false,
    batchAbortController: null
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
    analyzeAllBtn: document.getElementById('analyzeAllBtn'),
    analyzeAllBtnText: document.getElementById('analyzeAllBtnText'),
    batchProgressPanel: document.getElementById('batchProgressPanel'),
    batchStatusTitle: document.getElementById('batchStatusTitle'),
    batchProgressCount: document.getElementById('batchProgressCount'),
    batchProgressEta: document.getElementById('batchProgressEta'),
    batchModelBadge: document.getElementById('batchModelBadge'),
    batchDismissBtn: document.getElementById('batchDismissBtn'),
    batchProgressFill: document.getElementById('batchProgressFill'),
    batchCurrentItem: document.getElementById('batchCurrentItem'),
    batchHighlights: document.getElementById('batchHighlights'),
    batchTopPaper: document.getElementById('batchTopPaper'),
    batchRoleChips: document.getElementById('batchRoleChips'),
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
        const data = await res.json();
        appState.geminiServerConfigured = Boolean(data?.geminiConfigured);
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
          appState.sortAscending = col === 'importance' ? false : true;
        }
        updateSortIndicators();
        applyFilterAndRender();
      });
    });

    // Copy all DOIs
    elements.copyAllDoisBtn.addEventListener('click', copyAllResolvedDois);

    // Batch Analyze All
    if (elements.analyzeAllBtn) {
      elements.analyzeAllBtn.addEventListener('click', () => {
        if (appState.isBatchAnalyzing) {
          cancelBatchAnalysis();
        } else {
          startBatchAnalysis();
        }
      });
    }
    if (elements.batchDismissBtn) {
      elements.batchDismissBtn.addEventListener('click', () => {
        elements.batchProgressPanel.classList.add('hidden');
      });
    }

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

  function displayResults(data, options = {}) {
    if (!options.preserveAnalysis) {
      cancelBatchAnalysis();
      if (elements.batchProgressPanel) {
        elements.batchProgressPanel.classList.add('hidden');
      }
      appState.scanGeneration += 1;
      appState.analysisCache.clear();
      appState.expandedRowIndex = null;
      appState.sortColumn = 'index';
      appState.sortAscending = true;
      updateSortIndicators();
    }

    appState.rawData = data;
    appState.paper = data.paper || {};
    appState.references = (data.references || []).map((ref, idx) => ({
      ...ref,
      originalIndex: ref.originalIndex || idx + 1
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
        const role = appState.analysisCache.get(r.originalIndex)?.role || '';
        return (
          (r.title && r.title.toLowerCase().includes(q)) ||
          (r.authors && r.authors.toLowerCase().includes(q)) ||
          (r.venue && r.venue.toLowerCase().includes(q)) ||
          (r.doi && r.doi.toLowerCase().includes(q)) ||
          (r.year && r.year.includes(q)) ||
          (role && role.toLowerCase().includes(q))
        );
      });
    }

    // 3. Sorting
    filtered.sort((a, b) => {
      if (appState.sortColumn === 'index') {
        const valA = a.originalIndex || 0;
        const valB = b.originalIndex || 0;
        return appState.sortAscending ? valA - valB : valB - valA;
      }

      if (appState.sortColumn === 'year') {
        const valA = parseInt(a.year, 10) || 0;
        const valB = parseInt(b.year, 10) || 0;
        return appState.sortAscending ? valA - valB : valB - valA;
      }

      if (appState.sortColumn === 'importance') {
        const scoreA = appState.analysisCache.get(a.originalIndex)?.importanceScore;
        const scoreB = appState.analysisCache.get(b.originalIndex)?.importanceScore;
        const hasA = Number.isFinite(Number(scoreA));
        const hasB = Number.isFinite(Number(scoreB));
        if (!hasA && !hasB) return (a.originalIndex || 0) - (b.originalIndex || 0);
        if (!hasA) return 1;
        if (!hasB) return -1;
        const diff = appState.sortAscending
          ? Number(scoreA) - Number(scoreB)
          : Number(scoreB) - Number(scoreA);
        return diff !== 0 ? diff : (a.originalIndex || 0) - (b.originalIndex || 0);
      }

      if (appState.sortColumn === 'purpose') {
        const roleA = appState.analysisCache.get(a.originalIndex)?.role || '';
        const roleB = appState.analysisCache.get(b.originalIndex)?.role || '';
        if (!roleA && !roleB) return (a.originalIndex || 0) - (b.originalIndex || 0);
        if (!roleA) return 1;
        if (!roleB) return -1;
        const cmp = roleA.toLowerCase().localeCompare(roleB.toLowerCase());
        return appState.sortAscending ? cmp : -cmp;
      }

      const strA = String(a[appState.sortColumn] || '').toLowerCase();
      const strB = String(b[appState.sortColumn] || '').toLowerCase();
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
      const rowIndex = ref.originalIndex || idx + 1;
      tr.className = 'ref-row';
      tr.dataset.idx = String(rowIndex);

      const hasDoi = Boolean(ref.doi && ref.doi.trim().length > 0);
      const doiLink = hasDoi ? `https://doi.org/${encodeURIComponent(ref.doi)}` : '';
      const paperLink = ref.url || doiLink;

      const cachedAnalysis = appState.analysisCache.get(rowIndex);

      tr.innerHTML = `
        <td class="col-index">${rowIndex}</td>
        <td class="col-title">
          ${paperLink ? `<a href="${paperLink}" target="_blank" rel="noopener noreferrer" class="ref-title-link">${escapeHtml(ref.title)}</a>` : `<span>${escapeHtml(ref.title)}</span>`}
          ${ref.venue ? `<span class="ref-venue">${escapeHtml(ref.venue)}</span>` : ''}
        </td>
        <td class="col-authors">${escapeHtml(ref.authors || 'Unknown')}</td>
        <td class="col-year">${escapeHtml(ref.year || '—')}</td>
        <td class="col-purpose">${renderPurposeCellHtml(cachedAnalysis)}</td>
        <td class="col-importance">${renderImportanceCellHtml(cachedAnalysis)}</td>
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
              <button class="table-icon-btn find-doi-btn" data-title="${escapeHtml(ref.title)}" data-idx="${rowIndex}" title="Search Crossref for DOI">
                <svg viewBox="0 0 24 24" width="13" height="13" stroke="currentColor" stroke-width="2" fill="none">
                  <circle cx="11" cy="11" r="8"></circle>
                  <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                </svg>
              </button>
            `}
            <span class="row-expand-chevron" title="Analyze citation with Gemini" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none">
                <polyline points="6 9 12 15 18 9"></polyline>
              </svg>
            </span>
          </div>
        </td>
      `;

      tr.addEventListener('click', (e) => {
        if (e.target.closest('a, button')) return;
        toggleRowAnalysis(ref, tr);
      });

      fragment.appendChild(tr);

      if (appState.expandedRowIndex === rowIndex) {
        tr.classList.add('expanded');
        const detailRow = createAnalysisDetailRow();
        fragment.appendChild(detailRow);
        const cached = appState.analysisCache.get(rowIndex);
        if (cached) {
          renderAnalysisResult(detailRow.querySelector('.analysis-panel'), cached, ref, tr);
        } else {
          renderAnalysisLoading(detailRow.querySelector('.analysis-panel'));
        }
      }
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
        }, { preserveAnalysis: true });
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
      const enrichedRefs = items.map(r => {
        const analysis = appState.analysisCache.get(r.originalIndex);
        return analysis ? { ...r, analysis } : r;
      });
      const json = JSON.stringify({
        sourcePaper: appState.paper,
        totalReferences: items.length,
        references: enrichedRefs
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
    const hasAnyAnalysis = appState.analysisCache.size > 0;
    const headers = hasAnyAnalysis
      ? ['#', 'Title', 'Authors', 'Year', 'DOI', 'URL', 'Venue', 'Role', 'Role Confidence', 'Importance (1-100)', 'Importance Confidence']
      : ['#', 'Title', 'Authors', 'Year', 'DOI', 'URL', 'Venue'];
    const rows = items.map((r, idx) => {
      const base = [
        r.originalIndex || idx + 1,
        `"${(r.title || '').replace(/"/g, '""')}"`,
        `"${(r.authors || '').replace(/"/g, '""')}"`,
        r.year || '',
        `"${(r.doi || '').replace(/"/g, '""')}"`,
        `"${(r.url || '').replace(/"/g, '""')}"`,
        `"${(r.venue || '').replace(/"/g, '""')}"`
      ];
      if (hasAnyAnalysis) {
        const a = appState.analysisCache.get(r.originalIndex);
        base.push(
          `"${(a?.role || '').replace(/"/g, '""')}"`,
          a?.roleConfidence ?? '',
          a?.importanceScore ?? '',
          a?.importanceConfidence ?? ''
        );
      }
      return base;
    });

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

  // =========================================================================
  // Gemini Citation Analysis (Row Expand)
  // =========================================================================

  function createAnalysisDetailRow() {
    const detailRow = document.createElement('tr');
    detailRow.className = 'analysis-detail-row';
    detailRow.innerHTML = '<td colspan="8" class="analysis-detail-cell"><div class="analysis-panel"></div></td>';
    return detailRow;
  }

  function collapseExpandedRows() {
    elements.referencesTbody.querySelectorAll('tr.ref-row.expanded').forEach(r => r.classList.remove('expanded'));
    elements.referencesTbody.querySelectorAll('tr.analysis-detail-row').forEach(r => r.remove());
  }

  function getScoreToneClass(score) {
    const n = Number(score);
    if (n >= 70) return 'tone-high';
    if (n >= 40) return 'tone-medium';
    return 'tone-low';
  }

  function renderAnalysisLoading(panel) {
    panel.innerHTML = `
      <div class="analysis-loading">
        <div class="analysis-spinner"></div>
        <span>Analyzing citation role &amp; claim importance with Gemini...</span>
        <div class="analysis-mini-bar"><div class="analysis-mini-bar-fill"></div></div>
      </div>
    `;
  }

  function renderAnalysisResult(panel, analysis, ref, tr) {
    const impScore = Number(analysis.importanceScore) || 0;
    const roleConf = Number(analysis.roleConfidence) || 0;
    const impConf = Number(analysis.importanceConfidence) || 0;
    const impTone = getScoreToneClass(impScore);
    const roleConfTone = getScoreToneClass(roleConf);
    const impConfTone = getScoreToneClass(impConf);

    const ev = analysis.evidence || {};
    const evidencePills = [];
    if (ev.citationContextCount > 0) {
      evidencePills.push(`<span class="evidence-pill highlight">In-text contexts (${ev.citationContextCount})</span>`);
    }
    if (ev.hasOriginalAbstract || ev.hasCitedAbstract) {
      const absLabel = ev.hasOriginalAbstract && ev.hasCitedAbstract
        ? 'Both abstracts'
        : (ev.hasOriginalAbstract ? 'Original abstract' : 'Cited abstract');
      evidencePills.push(`<span class="evidence-pill highlight">${absLabel}</span>`);
    }
    if (evidencePills.length === 0) {
      evidencePills.push('<span class="evidence-pill">Metadata only</span>');
    }
    if (ev.isInfluential === true) {
      evidencePills.push('<span class="evidence-pill highlight">Influential citation</span>');
    }
    if (analysis.model) {
      evidencePills.push(`<span class="evidence-pill">${escapeHtml(analysis.model)}</span>`);
    }

    panel.innerHTML = `
      <div class="analysis-grid">
        <div class="analysis-card">
          <div class="analysis-card-header">
            <span class="analysis-card-title">Role in Original Paper</span>
          </div>
          <span class="role-badge">${escapeHtml(analysis.role)}</span>
          <p class="analysis-explanation">${escapeHtml(analysis.roleExplanation)}</p>
          <div class="confidence-row">
            <span class="confidence-label">Role Confidence</span>
            <div class="confidence-meter">
              <div class="confidence-track">
                <div class="confidence-fill" style="width: ${Math.max(0, Math.min(100, roleConf))}%"></div>
              </div>
              <span class="confidence-badge ${roleConfTone}">${roleConf}%</span>
            </div>
          </div>
        </div>

        <div class="analysis-card">
          <div class="analysis-card-header">
            <span class="analysis-card-title">Importance for Supporting Claims</span>
          </div>
          <div class="importance-score-row">
            <span class="importance-score-value ${impTone}">${impScore}</span>
            <span class="importance-score-max">/ 100</span>
          </div>
          <div class="score-bar-track">
            <div class="score-bar-fill ${impTone}" style="width: ${Math.max(1, Math.min(100, impScore))}%"></div>
          </div>
          <p class="analysis-explanation">${escapeHtml(analysis.importanceExplanation)}</p>
          <div class="confidence-row">
            <span class="confidence-label">Importance Confidence</span>
            <div class="confidence-meter">
              <div class="confidence-track">
                <div class="confidence-fill" style="width: ${Math.max(0, Math.min(100, impConf))}%"></div>
              </div>
              <span class="confidence-badge ${impConfTone}">${impConf}%</span>
            </div>
          </div>
        </div>
      </div>

      <div class="analysis-footer">
        <div class="evidence-pills">${evidencePills.join('')}</div>
        <button type="button" class="action-btn secondary-btn analysis-reanalyze-btn">Re-analyze</button>
      </div>
    `;

    panel.querySelector('.analysis-reanalyze-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleRowAnalysis(ref, tr, true);
    });
  }

  function renderAnalysisError(panel, message, ref, tr) {
    panel.innerHTML = `
      <div class="analysis-error-box">
        <p>${escapeHtml(message)}</p>
        <div>
          <button type="button" class="action-btn secondary-btn analysis-retry-btn">Retry</button>
        </div>
      </div>
    `;
    panel.querySelector('.analysis-retry-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleRowAnalysis(ref, tr, true);
    });
  }

  async function toggleRowAnalysis(ref, tr, forceRefresh = false) {
    const rowIndex = ref.originalIndex;
    const isAlreadyExpanded = appState.expandedRowIndex === rowIndex && tr.classList.contains('expanded');

    if (isAlreadyExpanded && !forceRefresh) {
      collapseExpandedRows();
      appState.expandedRowIndex = null;
      return;
    }

    collapseExpandedRows();
    appState.expandedRowIndex = rowIndex;
    tr.classList.add('expanded');

    const detailRow = createAnalysisDetailRow();
    tr.after(detailRow);
    const panel = detailRow.querySelector('.analysis-panel');

    if (!forceRefresh && appState.analysisCache.has(rowIndex)) {
      renderAnalysisResult(panel, appState.analysisCache.get(rowIndex), ref, tr);
      return;
    }

    renderAnalysisLoading(panel);
    const requestGeneration = appState.scanGeneration;

    try {
      const response = await fetch('/api/analyze-citation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          originalPaper: appState.paper,
          citedPaper: ref
        })
      });

      const data = await response.json();

      if (requestGeneration !== appState.scanGeneration) {
        return;
      }

      if (!response.ok || !data.success || !data.analysis) {
        throw new Error(data?.error || 'Failed to analyze citation with Gemini.');
      }

      appState.analysisCache.set(rowIndex, data.analysis);
      updateRowAnalysisCellsInDom(rowIndex, data.analysis);
      sortByImportanceDescending();

      if (appState.expandedRowIndex === rowIndex) {
        const updatedRow = elements.referencesTbody.querySelector(`tr.ref-row[data-idx="${rowIndex}"]`);
        if (updatedRow) {
          updatedRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    } catch (err) {
      if (requestGeneration === appState.scanGeneration && appState.expandedRowIndex === rowIndex && detailRow.isConnected) {
        renderAnalysisError(panel, err.message || 'Analysis failed.', ref, tr);
      }
    }
  }

  function renderPurposeCellHtml(analysis) {
    if (!analysis || !analysis.role) {
      return '<span class="cell-unknown">Unknown</span>';
    }
    const conf = Number.isFinite(Number(analysis.roleConfidence)) ? `Confidence: ${analysis.roleConfidence}%` : '';
    return `<span class="mini-role-pill" title="${escapeHtml(conf)}">${escapeHtml(analysis.role)}</span>`;
  }

  function renderImportanceCellHtml(analysis) {
    if (!analysis || !Number.isFinite(Number(analysis.importanceScore))) {
      return '<span class="cell-unknown">Unknown</span>';
    }
    const imp = Number(analysis.importanceScore);
    const tone = getScoreToneClass(imp);
    const conf = Number.isFinite(Number(analysis.importanceConfidence)) ? `Confidence: ${analysis.importanceConfidence}%` : '';
    return `<span class="mini-score-pill ${tone}" title="${escapeHtml(conf)}">${imp}/100</span>`;
  }

  function sortByImportanceDescending() {
    appState.sortColumn = 'importance';
    appState.sortAscending = false;
    updateSortIndicators();
    applyFilterAndRender();
  }

  function updateRowAnalysisCellsInDom(rowIndex, analysis) {
    const tr = elements.referencesTbody.querySelector(`tr.ref-row[data-idx="${rowIndex}"]`);
    if (!tr) return;

    const purposeCell = tr.querySelector('.col-purpose');
    if (purposeCell) purposeCell.innerHTML = renderPurposeCellHtml(analysis);

    const importanceCell = tr.querySelector('.col-importance');
    if (importanceCell) importanceCell.innerHTML = renderImportanceCellHtml(analysis);

    if (appState.expandedRowIndex === rowIndex) {
      const detailRow = tr.nextElementSibling;
      if (detailRow && detailRow.classList.contains('analysis-detail-row')) {
        const ref = appState.references.find(r => r.originalIndex === rowIndex);
        if (ref) {
          renderAnalysisResult(detailRow.querySelector('.analysis-panel'), analysis, ref, tr);
        }
      }
    }
  }

  // =========================================================================
  // Batch Analysis & Paper-Level Progress Bar
  // =========================================================================

  const BATCH_SIZE = 8;
  const BATCH_CONCURRENCY = 2;
  const BATCH_QUIPS = [
    'Weighing each citation against the paper\'s core claims...',
    'Separating foundational pillars from polite footnotes...',
    'Cross-checking abstracts and in-text citation trails...',
    'Distilling scholarly roles & confidence scores with Gemini...',
    'Mapping who carried the methodology vs. who set the stage...'
  ];

  function cancelBatchAnalysis() {
    if (appState.batchAbortController) {
      appState.batchAbortController.abort();
      appState.batchAbortController = null;
    }
    appState.isBatchAnalyzing = false;
    if (elements.analyzeAllBtn) {
      elements.analyzeAllBtn.classList.remove('is-running');
      elements.analyzeAllBtnText.textContent = 'Analyze All';
    }
  }

  function updateBatchProgressDisplay({ done, total, startTime, currentLabel, model, isDone, wasAborted }) {
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    const elapsedSec = Math.max(0.1, (Date.now() - startTime) / 1000);

    elements.batchProgressFill.style.width = `${pct}%`;
    elements.batchProgressCount.textContent = `${done} / ${total} papers (${pct}%)`;

    if (model) {
      elements.batchModelBadge.textContent = model;
      elements.batchModelBadge.classList.remove('hidden');
    }

    if (isDone) {
      elements.batchProgressEta.textContent = `Completed in ${elapsedSec.toFixed(1)}s`;
    } else if (wasAborted) {
      elements.batchProgressEta.textContent = `Stopped at ${elapsedSec.toFixed(1)}s`;
    } else if (done > 0 && done < total) {
      const rate = done / elapsedSec;
      const etaSec = Math.max(1, Math.round((total - done) / rate));
      elements.batchProgressEta.textContent = `${elapsedSec.toFixed(0)}s elapsed • ~${etaSec}s left`;
    } else {
      elements.batchProgressEta.textContent = `${elapsedSec.toFixed(0)}s elapsed`;
    }

    if (currentLabel !== undefined) {
      elements.batchCurrentItem.textContent = currentLabel;
    }

    // Live highlights: top paper + role breakdown
    if (appState.analysisCache.size > 0) {
      let topEntry = null;
      let topRef = null;
      const roleCounts = new Map();

      for (const ref of appState.references) {
        const analysis = appState.analysisCache.get(ref.originalIndex);
        if (!analysis) continue;
        roleCounts.set(analysis.role, (roleCounts.get(analysis.role) || 0) + 1);
        if (!topEntry || analysis.importanceScore > topEntry.importanceScore) {
          topEntry = analysis;
          topRef = ref;
        }
      }

      if (topEntry && topRef) {
        elements.batchHighlights.classList.remove('hidden');
        const shortTitle = topRef.title.length > 52 ? `${topRef.title.slice(0, 52)}...` : topRef.title;
        elements.batchTopPaper.innerHTML = `<strong>Top Claim Support:</strong> <span>${escapeHtml(shortTitle)}</span> <span class="mini-score-pill ${getScoreToneClass(topEntry.importanceScore)}">${topEntry.importanceScore}/100</span>`;
        const sortedRoles = Array.from(roleCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);
        elements.batchRoleChips.innerHTML = sortedRoles
          .map(([role, count]) => `<span class="batch-role-chip">${escapeHtml(role)}: ${count}</span>`)
          .join('');
      }
    }
  }

  async function startBatchAnalysis() {
    if (!appState.paper || appState.references.length === 0 || appState.isBatchAnalyzing) return;

    const total = appState.references.length;
    const pending = appState.references.filter(ref => !appState.analysisCache.has(ref.originalIndex));

    if (pending.length === 0) {
      elements.batchProgressPanel.classList.remove('hidden', 'active');
      elements.batchProgressPanel.classList.add('done');
      elements.batchDismissBtn.classList.remove('hidden');
      elements.batchStatusTitle.textContent = 'All cited papers are already analyzed!';
      updateBatchProgressDisplay({
        done: total,
        total,
        startTime: Date.now(),
        currentLabel: 'Click any row to inspect full explanations and confidence details.',
        isDone: true
      });
      showToast('All references already analyzed');
      return;
    }

    const controller = new AbortController();
    appState.isBatchAnalyzing = true;
    appState.batchAbortController = controller;
    const requestGeneration = appState.scanGeneration;
    const startTime = Date.now();

    elements.analyzeAllBtn.classList.add('is-running');
    elements.analyzeAllBtnText.textContent = 'Stop Analysis';

    elements.batchProgressPanel.classList.remove('hidden', 'done');
    elements.batchProgressPanel.classList.add('active');
    elements.batchDismissBtn.classList.add('hidden');
    elements.batchHighlights.classList.add('hidden');
    elements.batchModelBadge.classList.add('hidden');

    let quipIndex = 0;
    elements.batchStatusTitle.textContent = BATCH_QUIPS[0];

    const chunks = [];
    for (let i = 0; i < pending.length; i += BATCH_SIZE) {
      chunks.push(pending.slice(i, i + BATCH_SIZE));
    }

    let completedCount = total - pending.length;
    let activeModel = '';
    let firstError = null;
    let lastCurrentLabel = `Queued ${pending.length} papers in ${chunks.length} batch${chunks.length === 1 ? '' : 'es'}...`;

    updateBatchProgressDisplay({
      done: completedCount,
      total,
      startTime,
      currentLabel: lastCurrentLabel
    });

    const uiTimer = setInterval(() => {
      if (!appState.isBatchAnalyzing) return;
      const elapsed = Date.now() - startTime;
      const nextQuip = Math.floor(elapsed / 3500) % BATCH_QUIPS.length;
      if (nextQuip !== quipIndex) {
        quipIndex = nextQuip;
        elements.batchStatusTitle.textContent = BATCH_QUIPS[quipIndex];
      }
      updateBatchProgressDisplay({
        done: completedCount,
        total,
        startTime,
        model: activeModel
      });
    }, 250);

    let nextChunkIdx = 0;

    async function worker() {
      while (nextChunkIdx < chunks.length && !controller.signal.aborted && requestGeneration === appState.scanGeneration) {
        const myIdx = nextChunkIdx++;
        const chunk = chunks[myIdx];
        const preview = chunk[0]?.title ? chunk[0].title.slice(0, 50) : 'papers';
        const extra = chunk.length > 1 ? ` + ${chunk.length - 1} more` : '';
        lastCurrentLabel = `Batch ${myIdx + 1}/${chunks.length}: "${preview}${chunk[0]?.title?.length > 50 ? '...' : ''}"${extra}`;

        updateBatchProgressDisplay({
          done: completedCount,
          total,
          startTime,
          currentLabel: lastCurrentLabel,
          model: activeModel
        });

        try {
          const response = await fetch('/api/analyze-citations-batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              originalPaper: appState.paper,
              citedPapers: chunk.map(r => ({
                id: r.originalIndex,
                title: r.title,
                authors: r.authors,
                year: r.year,
                venue: r.venue,
                doi: r.doi,
                url: r.url,
                abstract: r.abstract || ''
              }))
            })
          });

          const data = await response.json();
          if (requestGeneration !== appState.scanGeneration) return;

          if (!response.ok || !data.success || !Array.isArray(data.results)) {
            throw new Error(data?.error || 'Batch analysis request failed.');
          }

          if (data.model) activeModel = data.model;

          for (const item of data.results) {
            appState.analysisCache.set(item.id, item);
            updateRowAnalysisCellsInDom(item.id, item);
          }
          completedCount = Math.min(total, completedCount + chunk.length);
          updateBatchProgressDisplay({
            done: completedCount,
            total,
            startTime,
            currentLabel: `Finished batch ${myIdx + 1}/${chunks.length}`,
            model: activeModel
          });
        } catch (err) {
          if (err.name === 'AbortError') return;
          if (!firstError) firstError = err;
          if (err.message && err.message.toLowerCase().includes('not configured')) {
            controller.abort();
            return;
          }
          completedCount = Math.min(total, completedCount + chunk.length);
        }
      }
    }

    const workers = Array.from({ length: Math.min(BATCH_CONCURRENCY, chunks.length) }, () => worker());
    await Promise.all(workers);
    clearInterval(uiTimer);

    if (requestGeneration !== appState.scanGeneration) return;

    const wasAborted = controller.signal.aborted && !firstError;
    appState.isBatchAnalyzing = false;
    appState.batchAbortController = null;
    elements.analyzeAllBtn.classList.remove('is-running');
    elements.analyzeAllBtnText.textContent = 'Analyze All';
    elements.batchProgressPanel.classList.remove('active');
    elements.batchDismissBtn.classList.remove('hidden');

    const analyzedTotal = appState.references.filter(r => appState.analysisCache.has(r.originalIndex)).length;

    if (analyzedTotal > 0) {
      sortByImportanceDescending();
    }

    if (firstError) {
      elements.batchStatusTitle.textContent = `Analyzed ${analyzedTotal} of ${total} papers (some failed)`;
      updateBatchProgressDisplay({
        done: analyzedTotal,
        total,
        startTime,
        currentLabel: firstError.message,
        model: activeModel,
        wasAborted: true
      });
      showToast(firstError.message, true);
    } else if (wasAborted) {
      elements.batchStatusTitle.textContent = `Paused at ${analyzedTotal} of ${total} papers`;
      updateBatchProgressDisplay({
        done: analyzedTotal,
        total,
        startTime,
        currentLabel: 'Click Analyze All again to resume remaining papers.',
        model: activeModel,
        wasAborted: true
      });
    } else {
      elements.batchProgressPanel.classList.add('done');
      elements.batchStatusTitle.textContent = `Completed analysis for ${analyzedTotal} cited papers`;
      updateBatchProgressDisplay({
        done: analyzedTotal,
        total,
        startTime,
        currentLabel: 'Click any row for full explanations & confidence scores, or export CSV/JSON.',
        model: activeModel,
        isDone: true
      });
      showToast(`Analyzed ${analyzedTotal} cited papers`);
    }
  }

  // Boot Application
  document.addEventListener('DOMContentLoaded', init);
})();
