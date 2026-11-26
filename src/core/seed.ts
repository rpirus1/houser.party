/**
 * Seeded randomness for `src/core`. `Math.random` is never used in core: every random choice comes
 * from a {@link Rng} built from a string seed, so the same seed always gives the same sequence.
 *
 * - {@link hashString}: 32-bit FNV-1a over UTF-16 code units, then a murmur3 finaliser so that
 *   seeds differing by one character still land far apart.
 * - {@link mulberry32}: small, fast 32-bit generator with good statistical quality for games.
 */

/** A source of floats in [0, 1). */
export type Rng = () => number;

/** Deterministic 32-bit unsigned hash of a string. */
export function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // murmur3 fmix32: spreads the bits of short, similar seeds.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** mulberry32 seeded with a 32-bit integer. Returns floats in [0, 1). */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A generator seeded from a string (e.g. `"houser-daily:2027-01-01"`). */
export function seededRng(seed: string): Rng {
  return mulberry32(hashString(seed));
}

/** Integer in [0, n). `n` must be a positive integer. */
export function randomInt(rng: Rng, n: number): number {
  if (!Number.isInteger(n) || n <= 0) throw new RangeError(`randomInt: n must be > 0 (got ${n})`);
  return Math.floor(rng() * n);
}

/** One element, chosen uniformly. `undefined` for an empty list. */
export function pick<T>(rng: Rng, items: readonly T[]): T | undefined {
  return items.length === 0 ? undefined : items[randomInt(rng, items.length)];
}

/** A shuffled copy (Fisher–Yates). The input is not changed. */
export function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(rng, i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/** Up to `k` distinct elements in random order. Fewer if the list is shorter. */
export function sample<T>(rng: Rng, items: readonly T[], k: number): T[] {
  return shuffle(rng, items).slice(0, Math.max(0, k));
}
