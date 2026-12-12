export const NFI_PREFIXES = new Set(['Har', 'Mel', 'Cad', 'Def']);
export const SFI_PREFIXES = new Set(['Ind', 'Del', 'Exo', 'Cel', 'Xan', 'Pri', 'Rel', 'Cha', 'Aff', 'Des', 'Ele', 'Ser']);
export const JACKAL_PREFIXES = new Set(['Jac']);

export const CORPUS_START_DATES = {
  NFI: '2020-07-24',    // Steam / NFI official launch
  SFI: '2009-07-01',    // Independence / SFI era start
  JACKAL: '2026-10-20', // Jackal Round 2 official launch
};

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_ALIAS_LENGTH = 64;

const MS_PER_DAY = 86_400_000;
const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIMESTAMP_RE = /^\[(\d{2}):(\d{2}):(\d{2})\]/;

export function getClusterForPrefix(prefix) {
  if (NFI_PREFIXES.has(prefix)) return 'NFI';
  if (SFI_PREFIXES.has(prefix)) return 'SFI';
  if (JACKAL_PREFIXES.has(prefix)) return 'JACKAL';
  return null;
}

export function parseLogMetadata(filename) {
  const m = String(filename || '').match(/(\d{4})-(\d{2})/);
  if (m) return { year: parseInt(m[1], 10), month: parseInt(m[2], 10) };
  return { year: null, month: null };
}

export function scanTemporalCoverage(lines) {
  const map = {};
  let currentDay = null;
  for (const line of lines) {
    const startMatch = line.match(/Logging started (\d{4}-\d{2}-\d{2})/);
    if (startMatch) {
      currentDay = startMatch[1];
      continue;
    }
    if (!currentDay || /^\[\d{2}:\d{2}:\d{2}\]\s*<System>/.test(line)) continue;
    const timeMatch = line.match(/^\[(\d{2}):/);
    if (timeMatch) {
      if (!map[currentDay]) map[currentDay] = new Set();
      map[currentDay].add(parseInt(timeMatch[1], 10));
    }
  }
  const finalMap = {};
  for (const day of Object.keys(map)) {
    finalMap[day] = Array.from(map[day]).sort((a, b) => a - b);
  }
  return finalMap;
}

export function processLogSplitting(text) {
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

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const dayMatch = line.match(/^Logging started (\d{4}-\d{2}-\d{2})/);
    if (dayMatch) {
      currentDay = dayMatch[1];
      pendingSystemLines = [];
      activeSessionCluster = null;
      continue;
    }
    if (!currentDay) continue;

    const sysMatch = line.match(systemMsgRegex);
    if (sysMatch) {
      if (sysMatch[1].includes('This is the Trade channel')) {
        pendingSystemLines = [line];
        activeSessionCluster = null;
      } else if (activeSessionCluster) {
        ensureDayHeader(activeSessionCluster, currentDay);
        fragments[activeSessionCluster].push(line);
      } else {
        pendingSystemLines.push(line);
      }
      continue;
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
  }

  return Object.keys(fragments)
    .filter((c) => fragments[c].length > 0)
    .map((c) => ({ cluster: c, lines: fragments[c], stats: stats[c] }));
}

export function parseDayNumber(dayStr) {
  const m = String(dayStr || '').match(DAY_KEY_RE);
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day) {
    return null;
  }
  return Math.floor(utc / MS_PER_DAY);
}

export function dayNumberToYear(dayNum) {
  return new Date(dayNum * MS_PER_DAY).getUTCFullYear();
}

export function getTodayUtcDayNumber(nowDate = new Date()) {
  return Math.floor(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate()) / MS_PER_DAY);
}

export function getCorpusStartDayNumber(corpusKey) {
  const startStr = CORPUS_START_DATES[corpusKey] || '2020-01-01';
  return parseDayNumber(startStr);
}

export function computeCorpusDayStats(corpusKey, logs, nowDate = new Date()) {
  const key = String(corpusKey || 'NFI').toUpperCase();
  const todayDayNum = getTodayUtcDayNumber(nowDate);
  let startDayNum = getCorpusStartDayNumber(key);

  const coveredDaySet = new Set();
  const servers = new Set();
  const contributors = new Set();
  let totalLines = 0;
  let totalFragments = 0;

  for (const log of logs) {
    if (log.cluster !== key) continue;
    totalFragments++;
    totalLines += log.line_count || 0;
    if (log.contributor_alias && log.contributor_alias !== 'Anonymous') {
      contributors.add(log.contributor_alias);
    }
    if (log.detected_servers) {
      for (const s of Object.keys(log.detected_servers)) servers.add(s);
    }
    if (log.temporal_map) {
      for (const dayKey of Object.keys(log.temporal_map)) {
        const dayNum = parseDayNumber(dayKey);
        if (dayNum !== null && dayNum <= todayDayNum) {
          coveredDaySet.add(dayNum);
        }
      }
    }
  }

  const sortedDays = Array.from(coveredDaySet).sort((a, b) => a - b);
  if (sortedDays.length > 0 && sortedDays[0] < startDayNum) {
    startDayNum = sortedDays[0];
  }

  const totalPossibleDays = Math.max(1, todayDayNum - startDayNum + 1);
  const coveredDays = sortedDays.length;
  const coveragePercent = Math.min(100, Math.round((coveredDays / totalPossibleDays) * 100));

  let maxGap = 0;
  let gapStartDayNum = null;
  let gapEndDayNum = null;

  if (sortedDays.length > 0) {
    // Initial gap: [startDayNum, sortedDays[0] - 1]
    const initialGap = sortedDays[0] - startDayNum;
    if (initialGap > maxGap) {
      maxGap = initialGap;
      gapStartDayNum = startDayNum;
      gapEndDayNum = sortedDays[0] - 1;
    }

    // Intermediate gaps: [sortedDays[i] + 1, sortedDays[i + 1] - 1]
    for (let i = 0; i < sortedDays.length - 1; i++) {
      const gap = sortedDays[i + 1] - sortedDays[i] - 1;
      if (gap > maxGap) {
        maxGap = gap;
        gapStartDayNum = sortedDays[i] + 1;
        gapEndDayNum = sortedDays[i + 1] - 1;
      }
    }

    // Trailing gap: [sortedDays[last] + 1, todayDayNum]
    const lastDay = sortedDays[sortedDays.length - 1];
    const trailingGap = todayDayNum - lastDay;
    if (trailingGap > maxGap) {
      maxGap = trailingGap;
      gapStartDayNum = lastDay + 1;
      gapEndDayNum = todayDayNum;
    }
  } else {
    maxGap = totalPossibleDays;
    gapStartDayNum = startDayNum;
    gapEndDayNum = todayDayNum;
  }

  return {
    totalLines,
    totalFragments,
    serverCount: servers.size,
    contributorCount: contributors.size,
    coveredDays,
    totalPossibleDays,
    coveragePercent,
    maxGap,
    gapStartYear: gapStartDayNum !== null ? dayNumberToYear(gapStartDayNum) : null,
    gapEndYear: gapEndDayNum !== null ? dayNumberToYear(gapEndDayNum) : null,
  };
}

export function computeYearCoverage(corpusKey, year, yearMonthsObj, nowDate = new Date()) {
  const key = String(corpusKey || 'NFI').toUpperCase();
  const corpusStart = getCorpusStartDayNumber(key);
  const today = getTodayUtcDayNumber(nowDate);

  const jan1 = Math.floor(Date.UTC(year, 0, 1) / MS_PER_DAY);
  const dec31 = Math.floor(Date.UTC(year, 11, 31) / MS_PER_DAY);

  const activeDaysSet = new Set();
  for (let m = 1; m <= 12; m++) {
    const mData = yearMonthsObj[m] || {};
    for (const dayKey of Object.keys(mData)) {
      const dn = parseDayNumber(dayKey);
      if (dn !== null && dn >= jan1 && dn <= dec31 && dn <= today) {
        activeDaysSet.add(dn);
      }
    }
  }

  const minActive = activeDaysSet.size > 0 ? Math.min(...activeDaysSet) : corpusStart;
  const effectiveCorpusStart = Math.min(corpusStart, minActive);

  const rangeStart = Math.max(jan1, effectiveCorpusStart);
  const rangeEnd = Math.min(dec31, today);
  const possibleDays = rangeEnd >= rangeStart ? rangeEnd - rangeStart + 1 : 0;

  if (possibleDays === 0) {
    return { activeDays: 0, possibleDays: 0, coverage: 0 };
  }

  let activeInRange = 0;
  for (const dn of activeDaysSet) {
    if (dn >= rangeStart && dn <= rangeEnd) activeInRange++;
  }

  return {
    activeDays: activeInRange,
    possibleDays,
    coverage: Math.min(100, Math.round((activeInRange / possibleDays) * 100)),
  };
}

export function computeMonthCoverage(corpusKey, year, month, mData, nowDate = new Date()) {
  const key = String(corpusKey || 'NFI').toUpperCase();
  const corpusStart = getCorpusStartDayNumber(key);
  const today = getTodayUtcDayNumber(nowDate);

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const firstOfMonth = Math.floor(Date.UTC(year, month - 1, 1) / MS_PER_DAY);
  const lastOfMonth = Math.floor(Date.UTC(year, month - 1, daysInMonth) / MS_PER_DAY);

  const activeDaysSet = new Set();
  for (const dayKey of Object.keys(mData || {})) {
    const dn = parseDayNumber(dayKey);
    if (dn !== null && dn >= firstOfMonth && dn <= lastOfMonth && dn <= today) {
      activeDaysSet.add(dn);
    }
  }

  const minActive = activeDaysSet.size > 0 ? Math.min(...activeDaysSet) : corpusStart;
  const effectiveCorpusStart = Math.min(corpusStart, minActive);

  const rangeStart = Math.max(firstOfMonth, effectiveCorpusStart);
  const rangeEnd = Math.min(lastOfMonth, today);
  const possibleDays = rangeEnd >= rangeStart ? rangeEnd - rangeStart + 1 : 0;

  if (possibleDays === 0) {
    return { activeDays: 0, possibleDays: 0, coverage: 0, daysInMonth };
  }

  let activeInRange = 0;
  for (const dn of activeDaysSet) {
    if (dn >= rangeStart && dn <= rangeEnd) activeInRange++;
  }

  return {
    activeDays: activeInRange,
    possibleDays,
    coverage: Math.min(100, Math.round((activeInRange / possibleDays) * 100)),
    daysInMonth,
  };
}

export function extractTimestampSeconds(line) {
  const m = String(line || '').match(TIMESTAMP_RE);
  if (!m) return null;
  return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10);
}

/**
 * Merges raw restored log lines grouped by day, deduplicating identical lines
 * while preserving original relative order for lines sharing the exact same second.
 */
export function mergeAndSortRestoredLines(allLines) {
  const dayGroups = {}; // { "YYYY-MM-DD": Set<string> }
  let currentDay = null;

  for (const rawLine of allLines) {
    const dayMatch = String(rawLine).match(/Logging started (\d{4}-\d{2}-\d{2})/);
    if (dayMatch) {
      currentDay = dayMatch[1];
      if (!dayGroups[currentDay]) dayGroups[currentDay] = new Set();
    } else if (currentDay) {
      const trimmed = String(rawLine).trim();
      if (trimmed) dayGroups[currentDay].add(trimmed);
    }
  }

  const finalOutput = [];
  for (const day of Object.keys(dayGroups).sort()) {
    finalOutput.push(`Logging started ${day}`);
    const indexed = Array.from(dayGroups[day]).map((line, idx) => ({
      line,
      idx,
      secs: extractTimestampSeconds(line),
    }));

    indexed.sort((a, b) => {
      if (a.secs === null && b.secs === null) return a.idx - b.idx;
      if (a.secs === null) return 1;
      if (b.secs === null) return -1;
      if (a.secs !== b.secs) return a.secs - b.secs;
      return a.idx - b.idx; // Preserve exact original order within the same second
    });

    for (const item of indexed) {
      finalOutput.push(item.line);
    }
    finalOutput.push('');
  }

  return finalOutput;
}
