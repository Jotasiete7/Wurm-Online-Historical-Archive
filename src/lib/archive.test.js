import { describe, it, expect } from 'vitest';
import {
  processLogSplitting,
  mergeAndSortRestoredLines,
  computeCorpusDayStats,
  computeYearCoverage,
  computeMonthCoverage,
} from './archive.js';

describe('processLogSplitting', () => {
  it('splits NFI, SFI, and JACKAL sessions cleanly with system headers', () => {
    const sample = [
      'Logging started 2026-10-20',
      '[12:00:00] <System> This is the Trade channel.',
      '[12:01:00] <Alice> (Har) WTS iron',
      '[12:02:00] <System> Server message in NFI',
      '[12:05:00] <System> This is the Trade channel.',
      '[12:06:00] <Bob> (Jac) WTB timber',
      '[12:07:00] <Cara> (Ind) WTS bricks',
    ].join('\n');

    const result = processLogSplitting(sample);
    const byCluster = Object.fromEntries(result.map((f) => [f.cluster, f]));

    expect(Object.keys(byCluster).sort()).toEqual(['JACKAL', 'NFI', 'SFI']);
    expect(byCluster.NFI.lines).toEqual([
      'Logging started 2026-10-20',
      '[12:00:00] <System> This is the Trade channel.',
      '[12:01:00] <Alice> (Har) WTS iron',
      '[12:02:00] <System> Server message in NFI',
    ]);
    expect(byCluster.JACKAL.stats).toEqual({ Jac: 1 });
    expect(byCluster.SFI.stats).toEqual({ Ind: 1 });
  });
});

describe('mergeAndSortRestoredLines', () => {
  it('sorts chronologically by timestamp while preserving original order within the same second', () => {
    const input = [
      'Logging started 2026-11-02',
      '[10:00:05] <Zed> (Har) First message at 10:00:05',
      '[10:00:05] <Alpha> (Har) Second message at 10:00:05',
      '[09:59:59] <Beta> (Har) Earlier message',
      '[10:00:05] <Zed> (Har) First message at 10:00:05', // exact duplicate
    ];

    const merged = mergeAndSortRestoredLines(input);
    expect(merged).toEqual([
      'Logging started 2026-11-02',
      '[09:59:59] <Beta> (Har) Earlier message',
      '[10:00:05] <Zed> (Har) First message at 10:00:05',
      '[10:00:05] <Alpha> (Har) Second message at 10:00:05',
      '',
    ]);
  });
});

describe('computeCorpusDayStats', () => {
  it('computes day-based coverage, corpus-scoped contributors, and exact gap year without off-by-one', () => {
    const now = new Date('2026-10-25T15:00:00Z'); // JACKAL start is 2026-10-20 -> 6 possible days (20..25)
    const logs = [
      {
        cluster: 'JACKAL',
        line_count: 100,
        contributor_alias: 'Alice',
        detected_servers: { Jac: 100 },
        temporal_map: { '2026-10-20': [12], '2026-10-24': [18], '2026-10-25': [9] },
      },
      {
        cluster: 'NFI',
        line_count: 500,
        contributor_alias: 'Bob',
        detected_servers: { Har: 500 },
        temporal_map: { '2026-10-20': [10] },
      },
    ];

    const stats = computeCorpusDayStats('JACKAL', logs, now);
    expect(stats.coveredDays).toBe(3);
    expect(stats.totalPossibleDays).toBe(6);
    expect(stats.coveragePercent).toBe(50);
    // Missing days are Oct 21, 22, 23 -> 3 consecutive days in 2026
    expect(stats.maxGap).toBe(3);
    expect(stats.gapStartYear).toBe(2026);
    expect(stats.gapEndYear).toBe(2026);
    expect(stats.contributorCount).toBe(1); // Only Alice (Bob is NFI)
    expect(stats.serverCount).toBe(1);
  });

  it('reports exact gap year when gap is strictly inside one year between two adjacent years', () => {
    const now = new Date('2026-02-02T12:00:00Z');
    const logs = [
      {
        cluster: 'NFI',
        line_count: 10,
        contributor_alias: 'Anonymous',
        detected_servers: { Har: 10 },
        temporal_map: {
          '2020-07-24': [1],
          '2025-12-31': [23],
          '2026-02-01': [0],
          '2026-02-02': [0],
        },
      },
    ];
    // Gap between 2020-07-24 and 2025-12-31 is huge, so test with continuous coverage except Jan 2026
    const denseMap = {};
    const start = Date.UTC(2020, 6, 24);
    const end2025 = Date.UTC(2025, 11, 31);
    for (let t = start; t <= end2025; t += 86400000) {
      denseMap[new Date(t).toISOString().slice(0, 10)] = [12];
    }
    denseMap['2026-02-01'] = [12];
    denseMap['2026-02-02'] = [12];

    const stats = computeCorpusDayStats('NFI', [{ ...logs[0], temporal_map: denseMap }], now);
    expect(stats.maxGap).toBe(31); // All 31 days of Jan 2026
    expect(stats.gapStartYear).toBe(2026);
    expect(stats.gapEndYear).toBe(2026);
  });
});

describe('computeYearCoverage & computeMonthCoverage', () => {
  it('clamps JACKAL 2026 denominator to launch date (2026-10-20) through today', () => {
    const now = new Date('2026-10-29T12:00:00Z'); // 10 days: Oct 20..29
    const months = {
      10: {
        '2026-10-20': [12],
        '2026-10-21': [12],
        '2026-10-22': [12],
        '2026-10-23': [12],
        '2026-10-24': [12],
      },
    };
    const yr = computeYearCoverage('JACKAL', 2026, months, now);
    expect(yr.possibleDays).toBe(10);
    expect(yr.activeDays).toBe(5);
    expect(yr.coverage).toBe(50);

    const mo = computeMonthCoverage('JACKAL', 2026, 10, months[10], now);
    expect(mo.possibleDays).toBe(10);
    expect(mo.coverage).toBe(50);
  });
});
