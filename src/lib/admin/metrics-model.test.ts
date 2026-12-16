import { describe, expect, it } from 'vitest';
import { fixtureRows } from './metrics-fixture';
import { buildModel, dayOf, num, pathLabel, slugLabel, type QueryRows } from './metrics-model';
import { QUERY_NAMES } from './metrics-sql';

const NOW = new Date('2026-12-16T15:00:00Z');
const F = { days: 7, bots: false, mine: false } as const;
const empty = Object.fromEntries(QUERY_NAMES.map((n) => [n, []])) as unknown as QueryRows;
const at = (d: string) => `${d} 00:00:00`;

describe('helpers', () => {
  it('num reads numbers and numeric strings, anything else is 0', () => {
    expect([num(3), num('4'), num('x'), num(null), num(undefined), num(NaN)]).toEqual([
      3, 4, 0, 0, 0, 0,
    ]);
  });
  it('dayOf, labels', () => {
    expect(dayOf('2026-12-16 00:00:00')).toBe('2026-12-16');
    expect(slugLabel('deep-house')).toBe('Deep house');
    expect(slugLabel('')).toBe('Unknown');
    expect(pathLabel('/')).toBe('Home');
  });
});

describe('buildModel', () => {
  it('an empty dataset gives zeros, not errors', () => {
    const m = buildModel(empty, F, NOW);
    expect(m.dates).toHaveLength(7);
    expect(m.kpis.map((k) => k.value)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(m.funnel.steps.map((s) => s.value)).toEqual([0, 0, 0, 0]);
    expect(m.traffic.pages).toEqual([]);
    expect(m.traffic.installedShare).toBeNull();
    expect(m.engagement.hours).toHaveLength(24);
  });

  it('KPIs: current against previous period, rates from the daily counts', () => {
    const rows: QueryRows = {
      ...empty,
      daily: [
        { day: at('2026-12-16'), event: 'page_view', first: 0, n: '100' },
        { day: at('2026-12-15'), event: 'game_start', first: 0, n: 10 },
        { day: at('2026-12-15'), event: 'game_complete', first: 0, n: 8 },
        { day: at('2026-12-15'), event: 'share_tap', first: 0, n: 2 },
        // Previous period (7 days earlier).
        { day: at('2026-12-05'), event: 'page_view', first: 0, n: 50 },
        { day: at('2026-12-05'), event: 'game_start', first: 0, n: 4 },
        { day: at('2026-12-05'), event: 'game_complete', first: 0, n: 2 },
        // Outside both periods: ignored.
        { day: at('2026-11-01'), event: 'page_view', first: 0, n: 999 },
      ],
    };
    const m = buildModel(rows, F, NOW);
    const k = Object.fromEntries(m.kpis.map((x) => [x.id, x]));
    expect(k['views']).toMatchObject({ value: 100, previous: 50 });
    expect(k['views']?.trend.at(-1)).toBe(100);
    expect(k['players']).toMatchObject({ value: 10, previous: 4 });
    expect(k['completion']?.value).toBeCloseTo(0.8);
    expect(k['completion']?.previous).toBeCloseTo(0.5);
    expect(k['shares']?.value).toBeCloseTo(0.25);
    expect(m.previousComplete).toBe(true);
  });

  it('90 days has no full previous period', () => {
    const m = buildModel(empty, { ...F, days: 90 }, NOW);
    expect(m.previousComplete).toBe(false);
    expect(m.kpis.every((k) => k.previous === null)).toBe(true);
  });

  it('funnel: steps with the share of the step before', () => {
    const d = at('2026-12-16');
    const m = buildModel(
      {
        ...empty,
        daily: [
          { day: d, event: 'game_start', first: 0, n: 20 },
          { day: d, event: 'game_round', first: 1, n: 18 },
          { day: d, event: 'game_round', first: 0, n: 70 },
          { day: d, event: 'game_complete', first: 0, n: 15 },
          { day: d, event: 'share_tap', first: 0, n: 3 },
        ],
      },
      F,
      NOW,
    );
    expect(m.funnel.steps.map((s) => s.value)).toEqual([20, 18, 15, 3]);
    expect(m.funnel.steps[1]?.detail).toBe('90% of previous');
    expect(m.funnel.steps[3]?.detail).toBe('20% of previous');
    expect(m.funnel.steps[0]?.detail).toBeUndefined();
  });

  it('returning players: games from a device with an earlier first play', () => {
    const d = at('2026-12-16');
    const m = buildModel(
      {
        ...empty,
        starts: [
          { day: d, bucket: '0', n: 6 },
          { day: d, bucket: '2-6', n: 3 },
          { day: d, bucket: '30+', n: 1 },
          { day: d, bucket: '', n: 50 },
        ],
      },
      F,
      NOW,
    );
    expect(m.kpis.find((k) => k.id === 'returning')?.value).toBeCloseTo(0.4);
    expect(m.players.returning.map((s) => s.key)).toEqual(['0', '2-6', '30+']);
    expect(m.players.returning[0]?.values.at(-1)).toBe(6);
  });

  it('stack layers: top five by total, the rest folded into Other', () => {
    const d = at('2026-12-16');
    const pages = ['/a', '/b', '/c', '/d', '/e', '/f', '/g'].map((key, i) => ({
      day: d,
      key,
      n: 70 - i * 10,
    }));
    const m = buildModel({ ...empty, pages }, F, NOW);
    expect(m.traffic.pages.map((s) => s.key)).toEqual(['/a', '/b', '/c', '/d', '/e', '__other']);
    expect(m.traffic.pages.at(-1)?.values.at(-1)).toBe(20 + 10);
  });

  it('learning: miss rates, confusion pairs, accuracy by round and experience', () => {
    const m = buildModel(
      {
        ...empty,
        answers: [
          { event: 'game_round', answer: 'deep-house', picked: 'deep-house', correct: 1, n: 3 },
          { event: 'game_round', answer: 'deep-house', picked: 'tech-house', correct: 0, n: 1 },
          {
            event: 'practice_round',
            answer: 'uk-garage',
            picked: 'speed-garage',
            correct: 0,
            n: 2,
          },
          { event: 'game_round', answer: 'old', picked: '', correct: 0, n: 5 },
        ],
        rounds: [
          { round: 1, difficulty: 'easy', correct: 1, hint: 0, bucket: '0', n: 9 },
          { round: 1, difficulty: 'easy', correct: 0, hint: 1, bucket: '0', n: 1 },
          { round: 5, difficulty: 'hard', correct: 1, hint: 0, bucket: '7-29', n: 1 },
        ],
      },
      F,
      NOW,
    );
    // Equal miss rates: the subgenre with more answers comes first.
    expect(m.learning.missed.slice(0, 2).map((x) => [x.key, x.value])).toEqual([
      ['old', 1],
      ['uk-garage', 1],
    ]);
    expect(m.learning.missed.find((x) => x.key === 'deep-house')?.value).toBeCloseTo(0.25);
    // Rows from before picks were recorded (picked '') are not a confusion pair.
    expect(m.learning.confusions.map((c) => c.label)).toEqual([
      'Uk garage heard as Speed garage',
      'Deep house heard as Tech house',
    ]);
    expect(m.learning.byRound[0]).toMatchObject({ label: 'Round 1 (easy)', value: 0.9 });
    expect(m.learning.byCohort.map((c) => c.key)).toEqual(['0', '7-29']);
    expect(m.learning.hints.find((h) => h.key === '1')?.value).toBe(0);
  });

  it('bots: people and bots per day, reasons, unlabelled and own page views', () => {
    const d = at('2026-12-16');
    const m = buildModel(
      {
        ...empty,
        agents: [
          { day: d, agent: '', reason: '', internal: 0, n: 40 },
          { day: d, agent: 'human', reason: '', internal: 1, n: 5 },
          { day: d, agent: 'bot', reason: 'webdriver', internal: 0, n: 3 },
          { day: d, agent: 'bot', reason: 'ua', internal: 0, n: 7 },
        ],
      },
      F,
      NOW,
    );
    expect(m.agents.daily.map((s) => s.values.at(-1))).toEqual([45, 10]);
    expect(m.agents.reasons.map((r) => r.key)).toEqual(['ua', 'webdriver']);
    expect(m.agents.unlabelled).toBe(40);
    expect(m.agents.internal).toBe(5);
  });

  it('the fixture builds a full model for every range', () => {
    for (const days of [7, 30, 90] as const) {
      const m = buildModel(
        fixtureRows({ days, bots: false, mine: false }, NOW),
        { ...F, days },
        NOW,
      );
      expect(m.dates).toHaveLength(days);
      expect(m.kpis.every((k) => Number.isFinite(k.value))).toBe(true);
      expect(m.traffic.installedShare).toBeGreaterThan(0);
      expect(m.learning.confusions.length).toBeGreaterThan(0);
    }
  });

  it('24 hours: hourly slots, rows matched by their hour', () => {
    const m = buildModel(
      {
        ...empty,
        daily: [
          { day: '2026-12-16 15:00:00', event: 'page_view', first: 0, n: 4 },
          { day: '2026-12-16 09:00:00', event: 'page_view', first: 0, n: 3 },
          // The previous 24 hours.
          { day: '2026-12-15 10:00:00', event: 'page_view', first: 0, n: 2 },
        ],
        pages: [{ day: '2026-12-16 15:00:00', key: '/', n: 4 }],
      },
      { days: 1, bots: false, mine: false },
      NOW,
    );
    expect(m.granularity).toBe('hour');
    expect(m.dates).toHaveLength(24);
    expect(m.dates.at(-1)).toBe('2026-12-16T15');
    const views = m.kpis.find((k) => k.id === 'views');
    expect(views).toMatchObject({ value: 7, previous: 2 });
    expect(views?.trend.at(-1)).toBe(4);
    expect(m.traffic.pages[0]?.values.at(-1)).toBe(4);
    expect(m.previousComplete).toBe(true);
  });

  it('days stay days', () => {
    expect(buildModel(empty, F, NOW).granularity).toBe('day');
    const fx = buildModel(
      fixtureRows({ days: 1, bots: false, mine: false }, NOW),
      { ...F, days: 1 },
      NOW,
    );
    expect(fx.kpis[0]?.value).toBeGreaterThan(0);
  });
});
