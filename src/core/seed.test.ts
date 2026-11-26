import { describe, expect, it } from 'vitest';
import { hashString, mulberry32, pick, randomInt, sample, seededRng, shuffle } from './seed';

const take = (rng: () => number, n: number) => Array.from({ length: n }, () => rng());

describe('hashString', () => {
  it('is deterministic and 32-bit unsigned', () => {
    expect(hashString('houser')).toBe(hashString('houser'));
    for (const s of ['', 'a', 'houser-daily:2027-01-01', 'ü✓']) {
      const h = hashString(s);
      expect(Number.isInteger(h)).toBe(true);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(2 ** 32);
    }
  });

  it('separates near-identical seeds', () => {
    const a = hashString('houser-daily:2027-01-01');
    const b = hashString('houser-daily:2027-01-02');
    expect(a).not.toBe(b);
    // At least a quarter of the bits differ (avalanche from the finaliser).
    const diff = (a ^ b).toString(2).replace(/0/g, '').length;
    expect(diff).toBeGreaterThanOrEqual(8);
  });
});

describe('mulberry32 / seededRng', () => {
  it('repeats the same sequence for the same seed', () => {
    expect(take(seededRng('x'), 20)).toEqual(take(seededRng('x'), 20));
    expect(take(mulberry32(42), 5)).toEqual(take(mulberry32(42), 5));
  });

  it('gives different sequences for different seeds', () => {
    expect(take(seededRng('x'), 5)).not.toEqual(take(seededRng('y'), 5));
  });

  it('stays in [0, 1) and is roughly uniform', () => {
    const values = take(seededRng('uniform'), 10_000);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
    const buckets = Array.from({ length: 10 }, () => 0);
    for (const v of values) {
      const i = Math.floor(v * 10);
      buckets[i] = (buckets[i] ?? 0) + 1;
    }
    for (const b of buckets) expect(b).toBeGreaterThan(850);
  });
});

describe('helpers', () => {
  it('randomInt stays in range and rejects bad n', () => {
    const rng = seededRng('int');
    for (let i = 0; i < 200; i++) {
      const v = randomInt(rng, 7);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(7);
    }
    expect(() => randomInt(rng, 0)).toThrow(RangeError);
    expect(() => randomInt(rng, 1.5)).toThrow(RangeError);
  });

  it('pick returns a member, or undefined for an empty list', () => {
    const rng = seededRng('pick');
    expect(['a', 'b', 'c']).toContain(pick(rng, ['a', 'b', 'c']));
    expect(pick(rng, [])).toBeUndefined();
  });

  it('shuffle is a permutation and does not mutate', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = shuffle(seededRng('s'), input);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...out].sort((a, b) => a - b)).toEqual(input);
    expect(shuffle(seededRng('s'), input)).toEqual(out);
  });

  it('sample returns k distinct items, capped by the list length', () => {
    const out = sample(seededRng('k'), ['a', 'b', 'c', 'd'], 3);
    expect(out).toHaveLength(3);
    expect(new Set(out).size).toBe(3);
    expect(sample(seededRng('k'), ['a'], 3)).toEqual(['a']);
    expect(sample(seededRng('k'), ['a'], -1)).toEqual([]);
  });
});
