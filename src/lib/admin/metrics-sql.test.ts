import { describe, expect, it } from 'vitest';
import { QUERY_NAMES, TABLE, buildQueries, parseFilters, windowDays } from './metrics-sql';

const NOW = new Date('2026-12-16T15:00:00Z');

describe('parseFilters', () => {
  it('accepts 7, 30 or 90 days and two switches; anything else is the default', () => {
    expect(parseFilters(new URLSearchParams('days=7&bots=1&mine=1'))).toEqual({
      days: 7,
      bots: true,
      mine: true,
    });
    expect(parseFilters(new URLSearchParams('days=31&bots=yes'))).toEqual({
      days: 30,
      bots: false,
      mine: false,
    });
    expect(parseFilters(new URLSearchParams("days=7;DROP&mine=1' OR 1=1"))).toEqual({
      days: 30,
      bots: false,
      mine: false,
    });
  });
});

describe('windowDays', () => {
  it('ends today (UTC) and spans the previous period too', () => {
    const w = windowDays(7, NOW);
    expect(w.current).toHaveLength(7);
    expect(w.current.at(-1)).toBe('2026-12-16');
    expect(w.current[0]).toBe('2026-12-10');
    expect(w.span).toHaveLength(14);
    expect(w.span[0]).toBe('2026-12-03');
  });

  it('never reaches past the three months Analytics Engine keeps', () => {
    const w = windowDays(90, NOW);
    expect(w.current).toHaveLength(90);
    expect(w.span).toHaveLength(90);
  });

  it('24 hours: the last 24 UTC hours, rolling, with the 24 before as the previous period', () => {
    const w = windowDays(1, NOW);
    expect(w.current).toHaveLength(24);
    expect(w.current.at(-1)).toBe('2026-12-16T15');
    expect(w.current[0]).toBe('2026-12-15T16');
    expect(w.span).toHaveLength(48);
    expect(w.span[0]).toBe('2026-12-14T16');
  });

  it('crosses month and year ends', () => {
    expect(windowDays(7, new Date('2027-01-02T01:00:00Z')).current[0]).toBe('2026-12-27');
  });
});

describe('buildQueries, 24 hours', () => {
  const q = buildQueries({ days: 1, bots: false, mine: false }, NOW);
  it('groups by hour and starts on the hour', () => {
    expect(q.pages).toContain("toStartOfInterval(timestamp, INTERVAL '1' HOUR)");
    expect(q.pages).not.toContain("INTERVAL '1' DAY");
    expect(q.pages).toContain("timestamp >= '2026-12-15T16:00:00Z'");
    expect(q.daily).toContain("timestamp >= '2026-12-14T16:00:00Z'");
  });
  it('accepts 1 from the request', () => {
    expect(parseFilters(new URLSearchParams('days=1')).days).toBe(1);
  });
});

describe('buildQueries', () => {
  const q = buildQueries({ days: 30, bots: false, mine: false }, NOW);

  it('has one query per section, each a single SELECT on the dataset', () => {
    expect(Object.keys(q).sort()).toEqual([...QUERY_NAMES].sort());
    for (const sql of Object.values(q)) {
      expect(sql.startsWith('SELECT ')).toBe(true);
      expect(sql).toContain(`FROM ${TABLE}`);
      expect(sql).not.toContain(';');
      // The binding's dialect (checked live): sampleInterval, ISO time bounds.
      expect(sql).toContain('sum(sampleInterval)');
      expect(sql).not.toContain('_sample_interval');
      expect(sql).not.toContain('toDateTime');
      expect(sql).toMatch(/timestamp >= '\d{4}-\d{2}-\d{2}T00:00:00Z'/);
    }
  });

  it('hides bots and own visits by default, and shows them when asked', () => {
    expect(q.pages).toContain(`blob7 != 'bot'`);
    expect(q.pages).toContain(`blob15 = ''`);
    expect(q.pages).toContain(`blob1 NOT LIKE '/admin%'`);
    const all = buildQueries({ days: 30, bots: true, mine: true }, NOW);
    expect(all.pages).not.toContain('blob7');
    expect(all.pages).not.toContain('blob15');
    expect(all.pages).not.toContain('/admin');
  });

  it('the bots section is never filtered, so it can say what the switches hide', () => {
    expect(q.agents).not.toContain(`blob7 != 'bot'`);
    expect(q.agents).not.toContain(`blob15 = ''`);
  });

  it('KPI queries cover both periods; section queries only the current one', () => {
    expect(q.daily).toContain(`'2026-11-17T00:00:00Z'`.replace('11-17', '10-18'));
    expect(q.starts).toContain(`'2026-10-18T00:00:00Z'`);
    expect(q.pages).toContain(`'2026-11-17T00:00:00Z'`);
  });

  it('landing sources leave out clicks inside Houser', () => {
    expect(q.sources).toContain(`blob9 != 'site'`);
    expect(q.sources).toContain(`blob9 != ''`);
  });
});
