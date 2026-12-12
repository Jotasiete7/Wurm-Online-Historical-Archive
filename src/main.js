import './style.css'
import { translations } from './translations'
import { supabase } from './lib/supabase'
import {
  MAX_UPLOAD_BYTES,
  MAX_ALIAS_LENGTH,
  parseLogMetadata,
  scanTemporalCoverage,
  processLogSplitting,
  computeCorpusDayStats,
  computeYearCoverage,
  computeMonthCoverage,
  mergeAndSortRestoredLines,
} from './lib/archive'

// Data State
let currentLang = 'en';
let RAW_LOGS = [];
let ARCHIVE_DATA = { NFI: [], SFI: [], JACKAL: [] };
let ARCHIVE_BUNDLES = [];
let CONTRIBUTORS = [];
let SELECTED_MONTHS = new Set();
let HAS_CONNECTION_ERROR = false;

function formatTemplate(template, vars = {}) {
  return String(template || '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? vars[k] : ''));
}

function getActiveCorpus() {
  return document.querySelector('.control-btn.active')?.dataset.corpus || 'nfi';
}

function isStorageDuplicateError(err) {
  if (!err) return false;
  const code = String(err.statusCode || err.status || '');
  const msg = String(err.message || err.error || '').toLowerCase();
  return code === '409' || msg.includes('already exists') || msg.includes('duplicate');
}

// Initialize UI
document.addEventListener('DOMContentLoaded', () => {
  const browserLang = navigator.language.startsWith('pt') ? 'pt' : 'en';
  currentLang = browserLang;
  document.querySelectorAll('.lang-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.lang === currentLang));
  setLanguage(currentLang);
  setupUpload();
  setupControls();
  setupLanguageSwitcher();
  loadAndRenderAll();
});

async function loadAndRenderAll() {
  await refreshArchivalState();
  const activeCorpus = getActiveCorpus();
  renderConnectionError();
  renderCoverage(activeCorpus);
  renderArchive();
  renderContributors();
}

async function fetchAllRawLogs(columns) {
  const PAGE_SIZE = 1000;
  const all = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase
      .from('raw_logs')
      .select(columns)
      .neq('verification_status', 'rejected')
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return all;
}

async function refreshArchivalState() {
  await fetchArchivalDataset();
  renderImpactStats(getActiveCorpus());
}

async function fetchArchivalDataset() {
  try {
    const data = await fetchAllRawLogs(
      'period_year, period_month, cluster, byte_size, line_count, temporal_map, detected_servers, contributor_alias'
    );
    HAS_CONNECTION_ERROR = false;
    RAW_LOGS = data;

    // 1. Global Contributors (for Hall of Contributors)
    const uniqueContributors = Array.from(new Set(data.map((d) => d.contributor_alias))).filter(
      (n) => n && n !== 'Anonymous'
    );
    CONTRIBUTORS = uniqueContributors.sort((a, b) => a.localeCompare(b));

    // 2. Coverage & Bundles in a single pass
    ARCHIVE_DATA = { NFI: [], SFI: [], JACKAL: [] };
    const bundleMap = {};

    data.forEach((log) => {
      if (!log.period_year || !log.period_month || !log.cluster) return;

      const corpusArr = ARCHIVE_DATA[log.cluster];
      if (corpusArr) {
        let yearEntry = corpusArr.find((y) => y.year === log.period_year);
        if (!yearEntry) {
          yearEntry = { year: log.period_year, months: {} };
          corpusArr.push(yearEntry);
        }
        if (!yearEntry.months[log.period_month]) yearEntry.months[log.period_month] = {};
        const tMap = log.temporal_map || {};
        Object.entries(tMap).forEach(([day, hours]) => {
          if (!yearEntry.months[log.period_month][day]) yearEntry.months[log.period_month][day] = [];
          yearEntry.months[log.period_month][day] = Array.from(
            new Set([...yearEntry.months[log.period_month][day], ...hours])
          ).sort((a, b) => a - b);
        });
      }

      const key = `${log.cluster}-${log.period_year}-${log.period_month}`;
      if (!bundleMap[key]) {
        bundleMap[key] = {
          corpus: log.cluster,
          year: log.period_year,
          month: log.period_month,
          files: 0,
          lines: 0,
          bytes: 0,
          daysMap: {},
          servers: new Set(),
        };
      }
      bundleMap[key].files++;
      bundleMap[key].lines += log.line_count || 0;
      bundleMap[key].bytes += log.byte_size || 0;
      if (log.temporal_map) {
        Object.keys(log.temporal_map).forEach((day) => {
          bundleMap[key].daysMap[day] = true;
        });
      }
      if (log.detected_servers) {
        Object.keys(log.detected_servers).forEach((s) => bundleMap[key].servers.add(s));
      }
    });

    ARCHIVE_BUNDLES = Object.values(bundleMap)
      .map((b) => {
        const { coverage } = computeMonthCoverage(b.corpus, b.year, b.month, b.daysMap);
        return { ...b, coverage, size: formatSize(b.bytes) };
      })
      .sort((a, b) => b.year - a.year || b.month - a.month);
  } catch (err) {
    console.error('Failed to fetch archival dataset:', err);
    HAS_CONNECTION_ERROR = true;
  }
}

function renderConnectionError() {
  const banner = document.getElementById('connection-error');
  if (!banner) return;
  if (!HAS_CONNECTION_ERROR) {
    banner.style.display = 'none';
    banner.replaceChildren();
    return;
  }

  const t = translations[currentLang];
  banner.style.display = 'flex';
  banner.replaceChildren();

  const msg = document.createElement('span');
  msg.textContent = t.connection_error;

  const retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = 'retry-btn';
  retryBtn.textContent = t.retry_btn;
  retryBtn.addEventListener('click', () => loadAndRenderAll());

  banner.append(msg, retryBtn);
}

function renderContributors() {
  const container = document.getElementById('contributors-list');
  if (!container) return;
  const t = translations[currentLang];

  container.replaceChildren();

  const titleEl = document.createElement('div');
  titleEl.className = 'contributors-title';
  titleEl.textContent = t.contributors_title || 'Hall of Contributors';

  const namesWrap = document.createElement('div');
  namesWrap.className = 'contributor-names';

  for (const name of CONTRIBUTORS) {
    const span = document.createElement('span');
    span.className = 'contributor-name';
    span.textContent = name;
    namesWrap.appendChild(span);
  }

  container.append(titleEl, namesWrap);
}

function setLanguage(lang) {
  currentLang = lang;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (translations[lang][key]) el.innerHTML = translations[lang][key];
  });
  const creditInput = document.getElementById('credit-input');
  const modalInput = document.getElementById('modal-alias-input');
  if (creditInput) creditInput.placeholder = translations[lang].upload_credit_placeholder;
  if (modalInput) modalInput.placeholder = translations[lang].upload_credit_placeholder;
  document.documentElement.lang = lang;
}

function setupLanguageSwitcher() {
  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.lang-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      setLanguage(btn.dataset.lang);
      const activeCorpus = getActiveCorpus();
      renderConnectionError();
      renderCoverage(activeCorpus);
      renderArchive();
      renderContributors();
      renderImpactStats(activeCorpus);
    });
  });
}

async function getSHA256(text) {
  const msgUint8 = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

function renderCoverage(corpus) {
  const container = document.getElementById('coverage-timeline');
  if (!container) return;
  container.innerHTML = '';
  const corpusKey = corpus.toUpperCase();
  const data = ARCHIVE_DATA[corpusKey] || [];
  const t = translations[currentLang];

  if (data.length === 0) {
    container.innerHTML = `<div class="empty-archival-state"><p class="archival-text">${HAS_CONNECTION_ERROR ? t.connection_error : t.no_data}</p></div>`;
    return;
  }

  [...data]
    .sort((a, b) => b.year - a.year)
    .forEach((yearData) => {
      const { coverage: yearCoverage } = computeYearCoverage(corpusKey, yearData.year, yearData.months);

      const yearRow = document.createElement('div');
      yearRow.className = 'year-row';
      yearRow.innerHTML = `
      <div class="year-label-flex">
        <div class="year-label">${t.year_label} ${yearData.year}</div>
        <div class="year-coverage-badge">${yearCoverage}% ${t.coverage_label}</div>
      </div>
      <div class="months-container">
      ${Array.from({ length: 12 }, (_, i) => {
        const mIdx = i + 1;
        const mData = yearData.months[mIdx] || {};
        const { coverage: monthCoverage, daysInMonth } = computeMonthCoverage(corpusKey, yearData.year, mIdx, mData);

        return `<div class="month-block" title="${t.month_label} ${t.coverage_label}: ${monthCoverage}%">
          <div class="month-header-flex">
            <div class="month-label-small">${new Date(2000, i).toLocaleString(currentLang, { month: 'narrow' })}</div>
            <div class="month-percentage-small">${monthCoverage}%</div>
          </div>
          <div class="day-grid">
            ${Array.from({ length: 31 }, (_, d) => {
              const dNum = d + 1;
              if (dNum > daysInMonth) return '<div class="day-slot disabled"></div>';

              const dKey = `${yearData.year}-${String(mIdx).padStart(2, '0')}-${String(dNum).padStart(2, '0')}`;
              const hrs = mData[dKey] || [];
              const dayCoverage = Math.round((hrs.length / 24) * 100);
              const dens = hrs.length > 0 ? Math.min(100, 20 + hrs.length * 15) : 0;

              const info =
                dens > 0
                  ? `${dKey}: ${hrs.length} ${t.hours_recovered} (${dayCoverage}%)`
                  : `${dKey}: ${t.missing_call}`;

              return `<div class="day-slot ${dens > 0 ? 'active' : 'empty'}"
                           style="opacity: ${dens > 0 ? dens / 100 : 1}"
                           title="${info}"></div>`;
            }).join('')}
          </div>
        </div>`;
      }).join('')}</div>`;
      container.appendChild(yearRow);
    });
}

function renderArchive() {
  const container = document.getElementById('archive-browser');
  if (!container) return;
  const t = translations[currentLang];
  const corpus = getActiveCorpus().toUpperCase();
  const years = Array.from(new Set(ARCHIVE_BUNDLES.filter((b) => b.corpus === corpus).map((b) => b.year))).sort(
    (a, b) => b - a
  );

  const restoreBtnLabel =
    SELECTED_MONTHS.size === 0
      ? t.restore_corpus
      : formatTemplate(t.restore_selected, { count: SELECTED_MONTHS.size });

  container.innerHTML = `
    <div class="archive-header">
      <div class="header-main">
        <h3 class="serif">${t.temporal_selection}</h3>
        <button type="button" id="bulk-restore-btn" class="download-btn" ${SELECTED_MONTHS.size === 0 ? 'disabled' : ''}>
          <span>${restoreBtnLabel}</span>
        </button>
      </div>
      <p class="archival-text">${t.archive_instruction}</p>
    </div>
    <div class="selection-grid">
      ${years
        .map(
          (year) => `
        <div class="selection-year-row">
          <div class="year-select-group">
            <div class="selection-year-label">${year}</div>
            <button type="button" class="year-select-btn" data-year="${year}">${t.select_all}</button>
          </div>
          <div class="selection-months">
            ${Array.from({ length: 12 }, (_, i) => {
              const mIdx = i + 1;
              const bundle = ARCHIVE_BUNDLES.find((b) => b.corpus === corpus && b.year === year && b.month === mIdx);
              const isSelected = SELECTED_MONTHS.has(`${year}-${mIdx}`);
              const pillTitle = bundle
                ? formatTemplate(t.coverage_pill, { pct: bundle.coverage })
                : t.missing_pill;
              const attrs = bundle
                ? `role="button" tabindex="0" aria-pressed="${isSelected}"`
                : 'aria-disabled="true"';
              return `<div class="month-pill ${bundle ? 'available' : 'unavailable'} ${isSelected ? 'selected' : ''}"
                     data-year="${year}" data-month="${mIdx}" title="${pillTitle}" ${attrs}>
                ${new Date(2000, i).toLocaleString(currentLang, { month: 'short' })}
              </div>`;
            }).join('')}
          </div>
        </div>
      `
        )
        .join('')}
    </div>
  `;

  container.querySelectorAll('.year-select-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const year = parseInt(btn.dataset.year, 10);
      const available = ARCHIVE_BUNDLES.filter((b) => b.corpus === corpus && b.year === year).map(
        (b) => `${year}-${b.month}`
      );
      if (available.every((k) => SELECTED_MONTHS.has(k))) available.forEach((k) => SELECTED_MONTHS.delete(k));
      else available.forEach((k) => SELECTED_MONTHS.add(k));
      renderArchive();
    });
  });

  const togglePill = (pill) => {
    const key = `${pill.dataset.year}-${pill.dataset.month}`;
    if (SELECTED_MONTHS.has(key)) SELECTED_MONTHS.delete(key);
    else SELECTED_MONTHS.add(key);
    renderArchive();
  };

  container.querySelectorAll('.month-pill.available').forEach((pill) => {
    pill.addEventListener('click', () => togglePill(pill));
    pill.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        togglePill(pill);
      }
    });
  });

  const bulkBtn = document.getElementById('bulk-restore-btn');
  if (bulkBtn) bulkBtn.addEventListener('click', (e) => handleBulkRestore(corpus, e));
}

async function handleBulkRestore(corpusKey, event) {
  const btn = event.currentTarget;
  const original = btn.innerHTML;
  const t = translations[currentLang];
  try {
    btn.disabled = true;
    const list = Array.from(SELECTED_MONTHS).map((k) => {
      const [y, m] = k.split('-');
      return { year: parseInt(y, 10), month: parseInt(m, 10) };
    });
    const allLines = [];
    let count = 0;
    for (const item of list) {
      btn.innerHTML = `<span>${t.downloading} ${++count}/${list.length}</span>`;
      const { data: fragments, error: queryError } = await supabase
        .from('raw_logs')
        .select('storage_key')
        .eq('cluster', corpusKey)
        .eq('period_year', item.year)
        .eq('period_month', item.month)
        .neq('verification_status', 'rejected');
      if (queryError) throw queryError;

      for (const frag of fragments || []) {
        const { data, error: downloadError } = await supabase.storage.from('logs-archive').download(frag.storage_key);
        if (downloadError) throw downloadError;
        if (data) {
          const textLines = (await data.text()).split(/\r?\n/);
          for (const line of textLines) allLines.push(line);
        }
      }
    }
    btn.innerHTML = `<span>${t.merging}</span>`;

    const finalOutput = mergeAndSortRestoredLines(allLines);

    const blob = new Blob([finalOutput.join('\n')], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `WurmArchive_${corpusKey}_Restored_${list.length}m.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    btn.innerHTML = `<span>${t.restored}</span>`;
    setTimeout(() => {
      SELECTED_MONTHS.clear();
      renderArchive();
    }, 2000);
  } catch (err) {
    console.error('Restore failed:', err);
    btn.innerHTML = `<span>${t.restore_error}</span>`;
    setTimeout(() => {
      btn.innerHTML = original;
      btn.disabled = false;
    }, 3000);
  }
}

function formatSize(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function setupControls() {
  document.querySelectorAll('.control-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.control-btn').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      SELECTED_MONTHS.clear();
      renderCoverage(btn.dataset.corpus);
      renderArchive();
      renderImpactStats(btn.dataset.corpus);
    });
  });
}

function renderImpactStats(corpus) {
  const t = translations[currentLang];
  const locale = currentLang === 'pt' ? 'pt-BR' : 'en-US';
  const corpusKey = corpus.toUpperCase();

  if (HAS_CONNECTION_ERROR) {
    document.getElementById('stat-lines').textContent = '--';
    document.getElementById('stat-fragments').textContent = '--';
    document.getElementById('stat-contributors').textContent = '--';
    document.getElementById('stat-servers').textContent = '--';
    document.getElementById('stat-coverage-value').textContent = '--';
    document.getElementById('stat-coverage-detail').textContent = '--';
    document.getElementById('stat-gap-value').textContent = '--';
    document.getElementById('stat-gap-detail').textContent = '--';
    return;
  }

  const stats = computeCorpusDayStats(corpusKey, RAW_LOGS);

  document.getElementById('stat-lines').textContent = stats.totalLines.toLocaleString(locale);
  document.getElementById('stat-fragments').textContent = stats.totalFragments.toLocaleString(locale);
  document.getElementById('stat-contributors').textContent = stats.contributorCount.toLocaleString(locale);
  document.getElementById('stat-servers').textContent = stats.serverCount.toLocaleString(locale);

  document.getElementById('stat-coverage-value').textContent = `${stats.coveragePercent}%`;
  document.getElementById('stat-coverage-detail').textContent =
    `${stats.coveredDays.toLocaleString(locale)} ${t.mission_of} ${stats.totalPossibleDays.toLocaleString(locale)} ${t.mission_days} ${t.mission_recovered}`;

  const gapValueEl = document.getElementById('stat-gap-value');
  const gapDetailEl = document.getElementById('stat-gap-detail');

  if (stats.maxGap > 0) {
    const yearLabel =
      stats.gapStartYear === stats.gapEndYear
        ? `${stats.gapStartYear}`
        : `${stats.gapStartYear}–${stats.gapEndYear}`;
    gapValueEl.textContent = `${stats.maxGap.toLocaleString(locale)} ${stats.maxGap === 1 ? t.mission_day_gap : t.mission_days_gap}`;
    gapDetailEl.textContent = `${t.mission_consecutive} · ${yearLabel}`;
  } else {
    gapValueEl.textContent = '0';
    gapDetailEl.textContent = t.complete_coverage;
  }
}

function setStatusMessage(statusEl, text, className) {
  statusEl.replaceChildren();
  if (!text) return;
  const p = document.createElement('p');
  p.className = className;
  p.textContent = text;
  statusEl.appendChild(p);
}

function setupUpload() {
  const dropZone = document.getElementById('drop-zone');
  const fileInput = document.getElementById('file-input');
  const status = document.getElementById('upload-status');
  const creditInput = document.getElementById('credit-input');
  if (!dropZone) return;

  dropZone.addEventListener('click', (e) => {
    if (e.target.id !== 'credit-input') fileInput.click();
  });
  dropZone.addEventListener('keydown', (e) => {
    if (e.target.id === 'credit-input') return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput.click();
    }
  });
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('drag-over');
  });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    handleFiles(e.dataTransfer.files);
  });
  fileInput.addEventListener('change', (e) => handleFiles(e.target.files));

  async function requestAlias() {
    const modal = document.getElementById('alias-modal');
    const input = document.getElementById('modal-alias-input');
    const cancelBtn = document.getElementById('modal-cancel-btn');
    const anonBtn = document.getElementById('modal-anon-btn');
    const confirmBtn = document.getElementById('modal-confirm-btn');

    modal.style.display = 'flex';
    input.value = '';
    input.focus();

    return new Promise((resolve) => {
      const cleanup = (val) => {
        modal.style.display = 'none';
        cancelBtn.onclick = null;
        anonBtn.onclick = null;
        confirmBtn.onclick = null;
        input.onkeydown = null;
        document.removeEventListener('keydown', onEscape);
        resolve(val);
      };
      const onEscape = (e) => {
        if (e.key === 'Escape') cleanup(null);
      };
      document.addEventListener('keydown', onEscape);
      cancelBtn.onclick = () => cleanup(null);
      anonBtn.onclick = () => cleanup('Anonymous');
      confirmBtn.onclick = () => cleanup(input.value.trim().slice(0, MAX_ALIAS_LENGTH) || 'Anonymous');
      input.onkeydown = (e) => {
        if (e.key === 'Enter') cleanup(input.value.trim().slice(0, MAX_ALIAS_LENGTH) || 'Anonymous');
      };
    });
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    const t = translations[currentLang];

    try {
      let contributor = creditInput.value.trim().slice(0, MAX_ALIAS_LENGTH);
      if (!contributor) {
        const chosen = await requestAlias();
        if (chosen === null) return; // User cancelled upload
        contributor = chosen;
        creditInput.value = contributor === 'Anonymous' ? '' : contributor;
      }

      setStatusMessage(status, t.upload_scanning, 'accent');
      let totalSuccess = 0;
      let totalErrors = 0;
      const oversizedNames = [];

      for (const file of files) {
        if (file.size > MAX_UPLOAD_BYTES) {
          oversizedNames.push(file.name);
          totalErrors++;
          continue;
        }

        try {
          const originalText = await file.text();
          const sourceHash = await getSHA256(originalText);
          const { year, month } = parseLogMetadata(file.name);

          // 1. Process Split
          const fragments = processLogSplitting(originalText);
          if (fragments.length === 0) continue;

          // 2. Upload Original (only if not already referenced)
          const { count: existingSourceCount, error: sourceCheckErr } = await supabase
            .from('raw_logs')
            .select('id', { count: 'exact', head: true })
            .eq('source_sha256', sourceHash);
          if (sourceCheckErr) throw sourceCheckErr;

          if (!existingSourceCount) {
            const originalKey = `source/${sourceHash}.txt`;
            const sourceBlob = new Blob([originalText], { type: 'text/plain' });
            const { error: origUploadErr } = await supabase.storage
              .from('logs-archive')
              .upload(originalKey, sourceBlob, { contentType: 'text/plain' });
            if (origUploadErr && !isStorageDuplicateError(origUploadErr)) {
              throw origUploadErr;
            }
          }

          // 3. Process Fragments
          for (const frag of fragments) {
            const fragText = frag.lines.join('\n');
            const fragHash = await getSHA256(fragText);

            // Check for duplicate fragment
            const { data: existing, error: dupCheckErr } = await supabase
              .from('raw_logs')
              .select('id')
              .eq('sha256', fragHash)
              .maybeSingle();
            if (dupCheckErr) throw dupCheckErr;
            if (existing) continue;

            const fragKey = `fragments/${fragHash}.txt`;
            const fragBlob = new Blob([fragText], { type: 'text/plain' });
            const { error: fragUploadErr } = await supabase.storage
              .from('logs-archive')
              .upload(fragKey, fragBlob, { contentType: 'text/plain' });
            if (fragUploadErr && !isStorageDuplicateError(fragUploadErr)) {
              throw fragUploadErr;
            }

            const temporalMap = scanTemporalCoverage(frag.lines);
            const firstDay = Object.keys(temporalMap).sort()[0];
            const resolvedYear = year || (firstDay ? parseInt(firstDay.slice(0, 4), 10) : null);
            const resolvedMonth = month || (firstDay ? parseInt(firstDay.slice(5, 7), 10) : null);

            const { error: insertError } = await supabase.from('raw_logs').insert({
              sha256: fragHash,
              filename: file.name.slice(0, 255),
              corpus: frag.cluster,
              cluster: frag.cluster,
              observed_servers: Object.keys(frag.stats),
              contributor_alias: contributor,
              browser_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              storage_key: fragKey,
              byte_size: fragBlob.size,
              line_count: frag.lines.length,
              period_year: resolvedYear,
              period_month: resolvedMonth,
              temporal_map: temporalMap,
              detected_servers: frag.stats,
              source_sha256: sourceHash,
              first_line_raw: frag.lines[0]?.substring(0, 500),
              last_line_raw: frag.lines[frag.lines.length - 1]?.substring(0, 500),
            });
            if (insertError) throw insertError;
            totalSuccess++;
          }
        } catch (err) {
          console.error(`Failed processing ${file.name}:`, err);
          totalErrors++;
        }
      }

      if (oversizedNames.length > 0 && totalSuccess === 0) {
        setStatusMessage(
          status,
          formatTemplate(t.upload_file_too_large, { name: oversizedNames[0] }),
          'error-text'
        );
      } else if (totalSuccess > 0 && totalErrors > 0) {
        setStatusMessage(
          status,
          formatTemplate(t.upload_partial_error, { saved: totalSuccess, failed: totalErrors }),
          'warning-text'
        );
        setTimeout(() => loadAndRenderAll(), 2500);
      } else if (totalSuccess > 0) {
        setStatusMessage(
          status,
          formatTemplate(t.upload_success, { count: totalSuccess }),
          'success'
        );
        setTimeout(async () => {
          setStatusMessage(status, '', '');
          await loadAndRenderAll();
        }, 2500);
      } else if (totalErrors > 0) {
        setStatusMessage(
          status,
          formatTemplate(t.upload_failed, { failed: totalErrors }),
          'error-text'
        );
      } else {
        setStatusMessage(status, t.upload_no_new, 'archival-meta');
      }
    } finally {
      fileInput.value = '';
    }
  }
}
