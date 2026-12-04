import './style.css'
import { translations } from './translations'
import { supabase } from './lib/supabase'

// Data State
let currentLang = 'en';
let ARCHIVE_DATA = { NFI: [], SFI: [], JACKAL: [] };
let ARCHIVE_BUNDLES = [];
let SELECTED_MONTHS = new Set(); 

const NFI_PREFIXES = new Set(['Har', 'Mel', 'Cad', 'Def']);
const SFI_PREFIXES = new Set(['Ind', 'Del', 'Exo', 'Cel', 'Xan', 'Pri', 'Rel', 'Cha', 'Aff', 'Des', 'Ele', 'Ser']);
const JACKAL_PREFIXES = new Set(['Jac']);

function getClusterForPrefix(prefix) {
  if (NFI_PREFIXES.has(prefix)) return 'NFI';
  if (SFI_PREFIXES.has(prefix)) return 'SFI';
  if (JACKAL_PREFIXES.has(prefix)) return 'JACKAL';
  return null;
}

// Initialize UI
document.addEventListener('DOMContentLoaded', () => {
  const browserLang = navigator.language.startsWith('pt') ? 'pt' : 'en';
  currentLang = browserLang;
  document.querySelectorAll('.lang-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.lang === currentLang));
  setLanguage(currentLang);
  setupUpload();
  setupControls();
  setupLanguageSwitcher();
  refreshArchivalState().then(() => {
    const activeCorpus = document.querySelector('.control-btn.active')?.dataset.corpus || 'nfi';
    renderCoverage(activeCorpus);
    renderArchive();
    renderRecentDiscoveries();
    renderContributors();
  });
});

async function fetchAllRawLogs(columns) {
  const PAGE_SIZE = 1000;
  const all = [];
  let from = 0;
  while (true) {
    const { data, error } = await supabase
      .from('raw_logs')
      .select(columns)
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
  await Promise.all([fetchArchivalDataset(), fetchRecentDiscoveries()]);
  const activeCorpus = document.querySelector('.control-btn.active')?.dataset.corpus || 'nfi';
  renderImpactStats(activeCorpus);
}

let RECENT_DISCOVERIES = [];
let CONTRIBUTORS = [];

async function fetchRecentDiscoveries() {
  try {
    const { data, error } = await supabase
      .from('raw_logs')
      .select('contributor_alias, cluster, period_year, period_month, temporal_map, created_at')
      .order('created_at', { ascending: false })
      .limit(5);
    if (error) throw error;
    RECENT_DISCOVERIES = data || [];
  } catch (err) { console.error(err); }
}

async function fetchArchivalDataset() {
  try {
    const data = await fetchAllRawLogs('period_year, period_month, cluster, byte_size, line_count, temporal_map, detected_servers, contributor_alias');

    // 1. Contributors
    const uniqueContributors = Array.from(new Set(data.map(d => d.contributor_alias))).filter(n => n && n !== 'Anonymous');
    CONTRIBUTORS = uniqueContributors.sort();

    // 2. Coverage & Bundles in a single pass
    ARCHIVE_DATA = { NFI: [], SFI: [], JACKAL: [] };
    const bundleMap = {};

    data.forEach(log => {
      if (!log.period_year || !log.period_month || !log.cluster) return;

      const corpusArr = ARCHIVE_DATA[log.cluster];
      if (corpusArr) {
        let yearEntry = corpusArr.find(y => y.year === log.period_year);
        if (!yearEntry) { yearEntry = { year: log.period_year, months: {} }; corpusArr.push(yearEntry); }
        if (!yearEntry.months[log.period_month]) yearEntry.months[log.period_month] = {};
        const tMap = log.temporal_map || {};
        Object.entries(tMap).forEach(([day, hours]) => {
          if (!yearEntry.months[log.period_month][day]) yearEntry.months[log.period_month][day] = [];
          yearEntry.months[log.period_month][day] = Array.from(new Set([...yearEntry.months[log.period_month][day], ...hours])).sort((a, b) => a - b);
        });
      }

      const key = `${log.cluster}-${log.period_year}-${log.period_month}`;
      if (!bundleMap[key]) {
        bundleMap[key] = { corpus: log.cluster, year: log.period_year, month: log.period_month, files: 0, lines: 0, bytes: 0, daysActive: new Set(), servers: new Set() };
      }
      bundleMap[key].files++;
      bundleMap[key].lines += (log.line_count || 0);
      bundleMap[key].bytes += (log.byte_size || 0);
      if (log.temporal_map) Object.keys(log.temporal_map).forEach(day => bundleMap[key].daysActive.add(day));
      if (log.detected_servers) Object.keys(log.detected_servers).forEach(s => bundleMap[key].servers.add(s));
    });

    ARCHIVE_BUNDLES = Object.values(bundleMap).map(b => {
      const days = new Date(b.year, b.month, 0).getDate();
      return { ...b, coverage: Math.min(100, Math.round((b.daysActive.size / days) * 100)), size: formatSize(b.bytes) };
    }).sort((a, b) => b.year - a.year || b.month - a.month);
  } catch (err) { console.error(err); }
}

function renderContributors() {
  const container = document.getElementById('contributors-list');
  if (!container) return;
  const t = translations[currentLang];

  container.innerHTML = `
    <div class="contributors-title">${t.contributors_title || 'Hall of Archeologists'}</div>
    <div class="contributor-names">
      ${CONTRIBUTORS.map(name => `<span class="contributor-name">${name}</span>`).join('')}
    </div>
  `;
}

function renderRecentDiscoveries() {
  const container = document.getElementById('discoveries-list');
  if (!container) return;
  const t = translations[currentLang];

  if (RECENT_DISCOVERIES.length === 0) {
    container.innerHTML = `<p class="archival-meta">${t.no_data}</p>`;
    return;
  }

  container.innerHTML = RECENT_DISCOVERIES.map(disc => {
    const days = Object.keys(disc.temporal_map || {}).length;
    const date = new Date(disc.created_at).toLocaleDateString(currentLang, { day: '2-digit', month: 'short', year: 'numeric' });
    const user = disc.contributor_alias === 'Anonymous' ? t.discovery_anonymous : disc.contributor_alias;
    
    return `
      <div class="discovery-card">
        <div class="discovery-icon">📜</div>
        <div class="discovery-info">
          <div class="discovery-user">${user}</div>
          <div class="discovery-meta">
            ${t.discovery_recovered} <span class="accent">${days} ${t.discovery_days}</span> 
            ${t.discovery_from} <span class="archival-meta">${disc.cluster}</span>
          </div>
        </div>
        <div class="discovery-date">${date}</div>
      </div>
    `;
  }).join('');
}

function setLanguage(lang) {
  currentLang = lang;
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    if (translations[lang][key]) el.innerHTML = translations[lang][key];
  });
  if (document.getElementById('credit-input')) document.getElementById('credit-input').placeholder = translations[lang].upload_credit_placeholder;
  if (document.getElementById('modal-alias-input')) document.getElementById('modal-alias-input').placeholder = translations[lang].upload_credit_placeholder;
  document.documentElement.lang = lang;
}

function setupLanguageSwitcher() {
  document.querySelectorAll('.lang-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.lang-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      setLanguage(btn.dataset.lang);
      renderCoverage(document.querySelector('.control-btn.active')?.dataset.corpus || 'nfi');
      renderArchive();
      renderContributors();
      renderImpactStats(document.querySelector('.control-btn.active')?.dataset.corpus || 'nfi');
    });
  });
}

async function getSHA256(text) {
  const msgUint8 = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

function parseLogMetadata(filename) {
  const m = filename.match(/(\d{4})-(\d{2})/);
  if (m) return { year: parseInt(m[1], 10), month: parseInt(m[2], 10) };
  return { year: null, month: null };
}

function scanTemporalCoverage(lines) {
  const map = {};
  let currentDay = null;
  lines.forEach(line => {
    const startMatch = line.match(/Logging started (\d{4}-\d{2}-\d{2})/);
    if (startMatch) { currentDay = startMatch[1]; return; }
    if (!currentDay || /^\[\d{2}:\d{2}:\d{2}\]\s*<System>/.test(line)) return;
    const timeMatch = line.match(/^\[(\d{2}):/);
    if (timeMatch) {
      if (!map[currentDay]) map[currentDay] = new Set();
      map[currentDay].add(parseInt(timeMatch[1], 10));
    }
  });
  const finalMap = {};
  Object.keys(map).forEach(day => { finalMap[day] = Array.from(map[day]).sort((a, b) => a - b); });
  return finalMap;
}

async function processLogSplitting(text) {
  const lines = text.split(/\r?\n/);
  const fragments = { NFI: [], SFI: [], JACKAL: [] };
  const stats = { NFI: {}, SFI: {}, JACKAL: {} };
  const lastDayHeader = { NFI: null, SFI: null, JACKAL: null };

  let currentDay = null;
  let pendingSystemLines = [];
  let activeSessionCluster = null;

  const prefixRegex = /^\[\d{2}:\d{2}:\d{2}\]\s*<[^>]+>\s*\(([A-Za-z]{3})\)/;
  const systemMsgRegex = /^\[\d{2}:\d{2}:\d{2}\]\s*<System>(.*)$/;

  const ensureDayHeader = (cluster, day) => {
    if (lastDayHeader[cluster] !== day) {
      fragments[cluster].push(`Logging started ${day}`);
      lastDayHeader[cluster] = day;
    }
  };

  lines.forEach(rawLine => {
    const line = rawLine.trim();
    if (!line) return;

    const dayMatch = line.match(/^Logging started (\d{4}-\d{2}-\d{2})/);
    if (dayMatch) {
      currentDay = dayMatch[1];
      pendingSystemLines = [];
      activeSessionCluster = null;
      return;
    }
    if (!currentDay) return;

    const sysMatch = line.match(systemMsgRegex);
    if (sysMatch) {
      // Novo cabeçalho do canal Trade substitui qualquer sessão muda anterior (ex: salto rápido de portal)
      if (sysMatch[1].includes('This is the Trade channel')) {
        pendingSystemLines = [line];
        activeSessionCluster = null;
      } else if (activeSessionCluster) {
        ensureDayHeader(activeSessionCluster, currentDay);
        fragments[activeSessionCluster].push(line);
      } else {
        pendingSystemLines.push(line);
      }
      return;
    }

    const match = line.match(prefixRegex);
    if (match) {
      const prefix = match[1].charAt(0).toUpperCase() + match[1].slice(1, 3).toLowerCase();
      const cluster = getClusterForPrefix(prefix);
      if (cluster) {
        ensureDayHeader(cluster, currentDay);
        if (pendingSystemLines.length > 0) {
          fragments[cluster].push(...pendingSystemLines);
          pendingSystemLines = [];
        }
        activeSessionCluster = cluster;
        fragments[cluster].push(line);
        stats[cluster][prefix] = (stats[cluster][prefix] || 0) + 1;
      }
    }
  });

  return Object.keys(fragments)
    .filter(c => fragments[c].length > 0)
    .map(c => ({ cluster: c, lines: fragments[c], stats: stats[c] }));
}

function renderCoverage(corpus) {
  const container = document.getElementById('coverage-timeline');
  if (!container) return;
  container.innerHTML = '';
  const corpusKey = corpus.toUpperCase();
  const data = ARCHIVE_DATA[corpusKey] || [];
  const totalDays = data.reduce((acc, y) => acc + Object.values(y.months).reduce((mAcc, m) => mAcc + Object.keys(m).length, 0), 0);
  if (document.getElementById('preservation-metric')) document.getElementById('preservation-metric').innerHTML = `${totalDays} <span class="archival-meta">${translations[currentLang].days_recovered}</span>`;
  
  if (data.length === 0) {
    container.innerHTML = `<div class="empty-archival-state"><p class="archival-text">${translations[currentLang].no_data}</p></div>`;
    return;
  }

  [...data].sort((a, b) => b.year - a.year).forEach(yearData => {
    let yearActiveDays = 0;
    let yearTotalDays = 0;
    for (let m = 1; m <= 12; m++) {
      yearActiveDays += Object.keys(yearData.months[m] || {}).length;
      yearTotalDays += new Date(yearData.year, m, 0).getDate();
    }
    const yearCoverage = Math.round((yearActiveDays / yearTotalDays) * 100);

    const yearRow = document.createElement('div');
    yearRow.className = 'year-row';
    yearRow.innerHTML = `
      <div class="year-label-flex">
        <div class="year-label">${translations[currentLang].year_label} ${yearData.year}</div>
        <div class="year-coverage-badge">${yearCoverage}% ${translations[currentLang].coverage_label}</div>
      </div>
      <div class="months-container">
      ${Array.from({ length: 12 }, (_, i) => {
        const mIdx = i + 1;
        const mData = yearData.months[mIdx] || {};
        const daysInMonth = new Date(yearData.year, mIdx, 0).getDate();
        const activeDaysCount = Object.keys(mData).length;
        const monthCoverage = Math.round((activeDaysCount / daysInMonth) * 100);
        
        return `<div class="month-block" title="${translations[currentLang].month_label || 'Month'} ${translations[currentLang].coverage_label || 'Coverage'}: ${monthCoverage}%">
          <div class="month-header-flex">
            <div class="month-label-small">${new Date(2000, i).toLocaleString(currentLang, { month: 'narrow' })}</div>
            <div class="month-percentage-small">${monthCoverage}%</div>
          </div>
          <div class="day-grid">
            ${Array.from({ length: 31 }, (_, d) => {
              const dNum = d + 1;
              const dKey = `${yearData.year}-${String(mIdx).padStart(2, '0')}-${String(dNum).padStart(2, '0')}`;
              const hrs = mData[dKey] || [];
              const dayCoverage = Math.round((hrs.length / 24) * 100);
              const dens = hrs.length > 0 ? Math.min(100, 20 + (hrs.length * 15)) : 0;
              
              if (dNum > daysInMonth) return '<div class="day-slot disabled"></div>';
              
              const info = dens > 0 
                ? `${dKey}: ${hrs.length} ${translations[currentLang].hours_recovered} (${dayCoverage}%)` 
                : `${dKey}: ${translations[currentLang].missing_call}`;
                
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
  const corpus = document.querySelector('.control-btn.active').dataset.corpus.toUpperCase();
  const years = Array.from(new Set(ARCHIVE_BUNDLES.filter(b => b.corpus === corpus).map(b => b.year))).sort((a, b) => b - a);

  container.innerHTML = `
    <div class="archive-header">
      <div class="header-main">
        <h3 class="serif">${translations[currentLang].temporal_selection}</h3>
        <button id="bulk-restore-btn" class="download-btn" ${SELECTED_MONTHS.size === 0 ? 'disabled' : ''}>
          <span>${SELECTED_MONTHS.size === 0 ? translations[currentLang].restore_corpus : `Restore Selected (${SELECTED_MONTHS.size})`}</span>
        </button>
      </div>
      <p class="archival-text">${translations[currentLang].archive_instruction}</p>
    </div>
    <div class="selection-grid">
      ${years.map(year => `
        <div class="selection-year-row">
          <div class="year-select-group">
            <div class="selection-year-label">${year}</div>
            <button class="year-select-btn" data-year="${year}">${translations[currentLang].select_all}</button>
          </div>
          <div class="selection-months">
            ${Array.from({ length: 12 }, (_, i) => {
              const mIdx = i + 1;
              const bundle = ARCHIVE_BUNDLES.find(b => b.corpus === corpus && b.year === year && b.month === mIdx);
              const isSelected = SELECTED_MONTHS.has(`${year}-${mIdx}`);
              return `<div class="month-pill ${bundle ? 'available' : 'unavailable'} ${isSelected ? 'selected' : ''}" 
                     data-year="${year}" data-month="${mIdx}" ${!bundle ? 'title="Missing"' : `title="${bundle.coverage}% coverage"`}>
                ${new Date(2000, i).toLocaleString(currentLang, { month: 'short' })}
              </div>`;
            }).join('')}
          </div>
        </div>
      `).join('')}
    </div>
  `;

  container.querySelectorAll('.year-select-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const year = parseInt(btn.dataset.year);
      const available = ARCHIVE_BUNDLES.filter(b => b.corpus === corpus && b.year === year).map(b => `${year}-${b.month}`);
      if (available.every(k => SELECTED_MONTHS.has(k))) available.forEach(k => SELECTED_MONTHS.delete(k));
      else available.forEach(k => SELECTED_MONTHS.add(k));
      renderArchive();
    });
  });

  container.querySelectorAll('.month-pill.available').forEach(pill => {
    pill.addEventListener('click', () => {
      const key = `${pill.dataset.year}-${pill.dataset.month}`;
      if (SELECTED_MONTHS.has(key)) SELECTED_MONTHS.delete(key);
      else SELECTED_MONTHS.add(key);
      renderArchive();
    });
  });

  if (document.getElementById('bulk-restore-btn')) document.getElementById('bulk-restore-btn').addEventListener('click', (e) => handleBulkRestore(corpus, e));
}

async function handleBulkRestore(corpusKey, event) {
  const btn = event.currentTarget;
  const original = btn.innerHTML;
  const t = translations[currentLang];
  try {
    btn.disabled = true;
    const list = Array.from(SELECTED_MONTHS).map(k => { const [y, m] = k.split('-'); return { year: parseInt(y), month: parseInt(m) }; });
    const allLines = [];
    let count = 0;
    for (const item of list) {
      btn.innerHTML = `<span>${t.downloading} ${++count}/${list.length}</span>`;
      const { data: fragments } = await supabase.from('raw_logs').select('storage_key').eq('cluster', corpusKey).eq('period_year', item.year).eq('period_month', item.month);
      for (const frag of fragments || []) {
        const { data } = await supabase.storage.from('logs-archive').download(frag.storage_key);
        if (data) allLines.push(...(await data.text()).split('\n'));
      }
    }
    btn.innerHTML = `<span>${t.merging}</span>`;
    
    const dayGroups = {}; // { "2026-01-01": Set([lines...]) }
    let currentDay = null;

    allLines.forEach(line => {
      const dayMatch = line.match(/Logging started (\d{4}-\d{2}-\d{2})/);
      if (dayMatch) {
        currentDay = dayMatch[1];
        if (!dayGroups[currentDay]) dayGroups[currentDay] = new Set();
      } else if (currentDay && line.trim()) {
        dayGroups[currentDay].add(line.trim());
      }
    });

    const finalOutput = [];
    Object.keys(dayGroups).sort().forEach(day => {
      finalOutput.push(`Logging started ${day}`);
      const sortedLines = Array.from(dayGroups[day]).sort();
      finalOutput.push(...sortedLines);
      finalOutput.push(""); // Spacer between days
    });

    const blob = new Blob([finalOutput.join('\n')], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `WurmArchive_${corpusKey}_Restored_${list.length}m.txt`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    btn.innerHTML = `<span>${t.restored}</span>`;
    setTimeout(() => { SELECTED_MONTHS.clear(); renderArchive(); }, 2000);
  } catch (err) { console.error(err); btn.innerHTML = original; btn.disabled = false; }
}

function formatSize(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function setupControls() {
  document.querySelectorAll('.control-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.control-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      SELECTED_MONTHS.clear();
      renderCoverage(btn.dataset.corpus);
      renderArchive();
      renderImpactStats(btn.dataset.corpus);
    });
  });
}

function renderImpactStats(corpus) {
  const t = translations[currentLang];
  const corpusKey = corpus.toUpperCase();
  const bundles = ARCHIVE_BUNDLES.filter(b => b.corpus === corpusKey);
  
  // 1. Raw Stats
  const totalLines = bundles.reduce((acc, b) => acc + (b.lines || 0), 0);
  const totalFragments = bundles.reduce((acc, b) => acc + (b.files || 0), 0);
  const allServers = new Set();
  bundles.forEach(b => b.servers?.forEach(s => allServers.add(s)));

  document.getElementById('stat-lines').textContent = totalLines.toLocaleString();
  document.getElementById('stat-fragments').textContent = totalFragments.toLocaleString();
  document.getElementById('stat-contributors').textContent = CONTRIBUTORS.length.toLocaleString();
  document.getElementById('stat-servers').textContent = allServers.size.toLocaleString();

  // 2. Mission Coverage
  const corpusStartMap = {
    NFI: { year: 2020, month: 1 },
    SFI: { year: 2009, month: 7 },
    JACKAL: { year: 2026, month: 10 }
  };
  const defaultStart = corpusStartMap[corpusKey] || { year: 2020, month: 1 };
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  // 3. Longest Gap & Effective Start
  const currentMonthIndex = currentYear * 12 + currentMonth;
  const monthIndices = bundles
    .map(b => b.year * 12 + b.month)
    .sort((a, b) => a - b);

  let startMonthIndex = defaultStart.year * 12 + defaultStart.month;
  if (monthIndices.length > 0 && monthIndices[0] < startMonthIndex) {
    startMonthIndex = monthIndices[0];
  }

  const totalPossibleMonths = Math.max(1, currentMonthIndex - startMonthIndex + 1);
  const uniqueMonths = new Set(bundles.map(b => `${b.year}-${b.month}`));
  const coveragePercent = Math.min(100, Math.round((uniqueMonths.size / totalPossibleMonths) * 100));

  document.getElementById('stat-coverage-value').textContent = `${coveragePercent}%`;
  document.getElementById('stat-coverage-detail').textContent = `${uniqueMonths.size} ${t.mission_of} ${totalPossibleMonths} ${t.mission_months} ${t.mission_recovered}`;

  let maxGap = 0;
  let gapStartIdx = null;
  let gapEndIdx = null;

  if (monthIndices.length > 0) {
    // Check gap from project start to first log
    const initialGap = monthIndices[0] - startMonthIndex;
    if (initialGap > 0) {
      maxGap = initialGap;
      gapStartIdx = startMonthIndex;
      gapEndIdx = monthIndices[0];
    }

    // Check gaps between logs
    for (let i = 0; i < monthIndices.length - 1; i++) {
      const gap = monthIndices[i+1] - monthIndices[i] - 1;
      if (gap > maxGap) {
        maxGap = gap;
        gapStartIdx = monthIndices[i];
        gapEndIdx = monthIndices[i+1];
      }
    }

    // Check gap from last log to now
    const trailingGap = currentMonthIndex - monthIndices[monthIndices.length - 1];
    if (trailingGap > maxGap) {
      maxGap = trailingGap;
      gapStartIdx = monthIndices[monthIndices.length - 1];
      gapEndIdx = currentMonthIndex;
    }
  } else {
    // No logs at all? The gap is the entire history
    maxGap = currentMonthIndex - startMonthIndex + 1;
    gapStartIdx = startMonthIndex;
    gapEndIdx = currentMonthIndex;
  }

  const gapValueEl = document.getElementById('stat-gap-value');
  const gapDetailEl = document.getElementById('stat-gap-detail');

  if (maxGap > 0) {
    // Fix: correct year calculation (index-1)/12
    const startY = Math.floor((gapStartIdx - 1) / 12);
    const endY = Math.floor((gapEndIdx - 1) / 12);
    const yearLabel = startY === endY ? `${startY}` : `${startY}–${endY}`;
    
    gapValueEl.textContent = `${maxGap} ${maxGap === 1 ? t.mission_month_gap : t.mission_months_gap}`;
    gapDetailEl.textContent = `${t.mission_consecutive} · ${yearLabel}`;
  } else {
    gapValueEl.textContent = "0";
    gapDetailEl.textContent = "Complete Coverage";
  }
}

function setupUpload() {
  const dropZone = document.getElementById('drop-zone');
  const fileInput = document.getElementById('file-input');
  const status = document.getElementById('upload-status');
  const creditInput = document.getElementById('credit-input');
  if (!dropZone) return;
  dropZone.addEventListener('click', (e) => { if (e.target.id !== 'credit-input') fileInput.click(); });
  dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('drag-over'); });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
  dropZone.addEventListener('drop', (e) => { e.preventDefault(); dropZone.classList.remove('drag-over'); handleFiles(e.dataTransfer.files); });
  fileInput.addEventListener('change', (e) => handleFiles(e.target.files));

  async function requestAlias() {
    const modal = document.getElementById('alias-modal');
    const input = document.getElementById('modal-alias-input');
    const anonBtn = document.getElementById('modal-anon-btn');
    const confirmBtn = document.getElementById('modal-confirm-btn');
    const t = translations[currentLang];
    
    modal.style.display = 'flex';
    input.value = '';
    input.focus();

    return new Promise((resolve) => {
      const cleanup = (val) => {
        modal.style.display = 'none';
        anonBtn.onclick = null;
        confirmBtn.onclick = null;
        input.onkeydown = null;
        resolve(val || 'Anonymous');
      };
      anonBtn.onclick = () => cleanup('Anonymous');
      confirmBtn.onclick = () => cleanup(input.value);
      input.onkeydown = (e) => { if (e.key === 'Enter') cleanup(input.value); };
    });
  }

  async function handleFiles(files) {
    if (files.length === 0) return;
    
    let contributor = creditInput.value;
    if (!contributor) {
      contributor = await requestAlias();
      creditInput.value = contributor;
    }

    status.innerHTML = `<p class="accent">Archaeological Scanning...</p>`;
    let totalSuccess = 0;

    for (const file of files) {
      try {
        const originalText = await file.text();
        const sourceHash = await getSHA256(originalText);
        const { year, month } = parseLogMetadata(file.name);
        
        // 1. Process Split
        const fragments = await processLogSplitting(originalText);
        if (fragments.length === 0) continue;

        // 2. Upload Original (only if this exact source file was never archived before, avoiding 400 Duplicate logs)
        const { count: existingSourceCount } = await supabase
          .from('raw_logs')
          .select('id', { count: 'exact', head: true })
          .eq('source_sha256', sourceHash);
        if (!existingSourceCount) {
          const originalKey = `source/${sourceHash}.txt`;
          await supabase.storage.from('logs-archive').upload(originalKey, file);
        }

        // 3. Process Fragments
        for (const frag of fragments) {
          const fragText = frag.lines.join('\n');
          const fragHash = await getSHA256(fragText);
          
          // Check for duplicate fragment
          const { data: existing } = await supabase.from('raw_logs').select('id').eq('sha256', fragHash).maybeSingle();
          if (existing) continue;

          const fragKey = `fragments/${fragHash}.txt`;
          await supabase.storage.from('logs-archive').upload(fragKey, new Blob([fragText], { type: 'text/plain' }));

          const temporalMap = scanTemporalCoverage(frag.lines);
          const firstDay = Object.keys(temporalMap).sort()[0];
          const resolvedYear = year || (firstDay ? parseInt(firstDay.slice(0, 4), 10) : null);
          const resolvedMonth = month || (firstDay ? parseInt(firstDay.slice(5, 7), 10) : null);
          
          const { error: insertError } = await supabase.from('raw_logs').insert({
            sha256: fragHash,
            filename: file.name,
            corpus: frag.cluster,
            cluster: frag.cluster,
            observed_servers: Object.keys(frag.stats),
            contributor_alias: contributor,
            browser_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            storage_key: fragKey,
            byte_size: fragText.length,
            line_count: frag.lines.length,
            period_year: resolvedYear,
            period_month: resolvedMonth,
            temporal_map: temporalMap,
            detected_servers: frag.stats,
            source_sha256: sourceHash,
            first_line_raw: frag.lines[0]?.substring(0, 500),
            last_line_raw: frag.lines[frag.lines.length - 1]?.substring(0, 500)
          });
          if (insertError) throw insertError;
          totalSuccess++;
        }
      } catch (err) { console.error(err); }
    }

    if (totalSuccess > 0) {
      status.innerHTML = `<p class="success">✓ ${totalSuccess} fragments archived successfully.</p>`;
      setTimeout(async () => { 
        status.innerHTML = ''; 
        await refreshArchivalState(); 
        renderCoverage(document.querySelector('.control-btn.active').dataset.corpus); 
        renderArchive(); 
        renderRecentDiscoveries();
        renderContributors();
      }, 3000);
    } else {
      status.innerHTML = `<p class="archival-meta">No new fragments identified.</p>`;
    }
  }
}
