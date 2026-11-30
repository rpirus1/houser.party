import { describe, expect, it } from 'vitest';
import { isLiked, streak, type RoundRecord } from '../../core/progress';
import { uniformDna } from '../../core/types';
import { STORAGE_KEY, localStorageAdapter, type StorageLike } from './storage';
import { createProgressStore } from './store';

class FakeStorage implements StorageLike {
  data = new Map<string, string>();
  writes = 0;
  failWrites = false;
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.failWrites) throw new DOMException('full', 'QuotaExceededError');
    this.writes++;
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

const rounds = (correct: number): RoundRecord[] =>
  Array.from({ length: 5 }, (_, i) => ({
    answer: 'deep-house',
    picked: i < correct ? 'deep-house' : 'tech-house',
    correct: i < correct,
    hint: false,
  }));

const dnaOf = (slug: string) => (slug === 'deep-house' ? uniformDna(3) : undefined);

describe('localStorageAdapter', () => {
  it('reads, writes and removes one key', () => {
    const fake = new FakeStorage();
    const a = localStorageAdapter(() => fake);
    expect(a.available).toBe(true);
    expect(a.read()).toBeNull();
    expect(a.write('{"x":1}')).toBe(true);
    expect(fake.data.get(STORAGE_KEY)).toBe('{"x":1}');
    expect(a.read()).toBe('{"x":1}');
    expect(a.remove()).toBe(true);
    expect(a.read()).toBeNull();
    // The probe leaves nothing behind.
    expect([...fake.data.keys()]).toEqual([]);
  });

  it('is unavailable, and never throws, when accessing storage throws (private mode)', () => {
    const a = localStorageAdapter(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(a.available).toBe(false);
    expect(a.read()).toBeNull();
    expect(a.write('x')).toBe(false);
    expect(a.remove()).toBe(false);
  });

  it('is unavailable when storage is missing or cannot be written', () => {
    expect(localStorageAdapter(() => null).available).toBe(false);
    const full = new FakeStorage();
    full.failWrites = true;
    expect(localStorageAdapter(() => full).available).toBe(false);
  });

  it('write and read report failure instead of throwing later', () => {
    const fake = new FakeStorage();
    const a = localStorageAdapter(() => fake);
    fake.failWrites = true;
    expect(a.write('x')).toBe(false);
    fake.getItem = () => {
      throw new Error('boom');
    };
    expect(a.read()).toBeNull();
  });
});

describe('progress store', () => {
  const make = (fake = new FakeStorage(), today = '2026-11-30') => {
    const store = createProgressStore(
      localStorageAdapter(() => fake),
      () => today,
    );
    return { fake, store };
  };

  it('starts empty and not loaded', () => {
    const { store } = make();
    expect(store.state.get().days).toEqual({});
    expect(store.status.get()).toEqual({ loaded: false, persistent: true, notice: null });
    store.load();
    expect(store.status.get()).toEqual({ loaded: true, persistent: true, notice: null });
  });

  it('saves a finished day and loads it back in a new store (a reload)', () => {
    const { fake, store } = make();
    store.load();
    store.recordDay('2026-11-30', rounds(4));
    expect(fake.data.has(STORAGE_KEY)).toBe(true);

    const again = createProgressStore(
      localStorageAdapter(() => fake),
      () => '2026-11-30',
    );
    again.load();
    expect(again.state.get().days['2026-11-30']?.score).toBe(4);
    expect(streak(again.state.get(), '2026-11-30').current).toBe(1);
    expect(again.state.get().ear['deep-house']).toEqual({ correct: 4, total: 5 });
  });

  it('does not write when nothing changes (a day already recorded)', () => {
    const { fake, store } = make();
    store.load();
    store.recordDay('2026-11-30', rounds(4));
    const writes = fake.writes;
    store.recordDay('2026-11-30', rounds(5));
    expect(fake.writes).toBe(writes);
    expect(store.state.get().days['2026-11-30']?.score).toBe(4);
  });

  it('records practice for the ear only', () => {
    const { store } = make();
    store.load();
    store.recordPractice({ answer: 'deep-house', correct: true });
    expect(store.state.get().ear['deep-house']).toEqual({ correct: 1, total: 1 });
    expect(store.state.get().days).toEqual({});
    expect(store.state.get().firstPlayed).toBe('2026-11-30');
  });

  it('toggles a like on and off and keeps taste in step', () => {
    const { store } = make();
    store.load();
    const rec = { trackId: 't1', subgenre: 'deep-house' };
    expect(store.toggleLike(rec, dnaOf)).toBe(true);
    expect(isLiked(store.state.get(), 't1')).toBe(true);
    expect(store.state.get().taste.dna).toEqual(uniformDna(3));
    expect(store.toggleLike(rec, dnaOf)).toBe(false);
    expect(store.state.get().taste.dna).toBeNull();
  });

  it('read-modify-write: a change in another tab is not overwritten', () => {
    const fake = new FakeStorage();
    const tabA = createProgressStore(
      localStorageAdapter(() => fake),
      () => '2026-11-30',
    );
    const tabB = createProgressStore(
      localStorageAdapter(() => fake),
      () => '2026-11-30',
    );
    tabA.load();
    tabB.load();
    tabA.recordDay('2026-11-29', rounds(3));
    tabB.recordDay('2026-11-30', rounds(2)); // B has never seen A's day
    const days = Object.keys(tabB.state.get().days).sort();
    expect(days).toEqual(['2026-11-29', '2026-11-30']);
  });

  it('reset clears the state and the stored key', () => {
    const { fake, store } = make();
    store.load();
    store.recordDay('2026-11-30', rounds(4));
    store.toggleLike({ trackId: 't1', subgenre: 'deep-house' }, dnaOf);
    store.reset();
    expect(fake.data.has(STORAGE_KEY)).toBe(false);
    expect(store.state.get().days).toEqual({});
    expect(store.state.get().likes).toEqual([]);
    const again = createProgressStore(localStorageAdapter(() => fake));
    again.load();
    expect(again.state.get().days).toEqual({});
  });

  it('works without storage: in memory for the visit, flagged as not persistent', () => {
    const store = createProgressStore(
      localStorageAdapter(() => {
        throw new Error('blocked');
      }),
      () => '2026-11-30',
    );
    store.load();
    expect(store.status.get()).toMatchObject({ loaded: true, persistent: false });
    store.recordDay('2026-11-30', rounds(3));
    store.recordPractice({ answer: 'deep-house', correct: true });
    store.toggleLike({ trackId: 't1', subgenre: 'deep-house' }, dnaOf);
    const s = store.state.get();
    expect(s.days['2026-11-30']?.score).toBe(3);
    expect(s.ear['deep-house']?.total).toBe(6);
    expect(isLiked(s, 't1')).toBe(true);
    expect(store.status.get().persistent).toBe(false);
    store.reset();
    expect(store.state.get().days).toEqual({});
  });

  it('a write that fails (full storage) keeps the state and flips persistent off', () => {
    const { fake, store } = make();
    store.load();
    fake.failWrites = true;
    store.recordDay('2026-11-30', rounds(3));
    expect(store.status.get().persistent).toBe(false);
    expect(store.state.get().days['2026-11-30']?.score).toBe(3);
  });

  it('corrupt stored data resets safely and says so', () => {
    for (const raw of ['not json {', '{"version":99}', '[]', '"x"']) {
      const fake = new FakeStorage();
      fake.data.set(STORAGE_KEY, raw);
      const store = createProgressStore(localStorageAdapter(() => fake));
      store.load();
      expect(store.state.get().days).toEqual({});
      expect(store.status.get().notice).toBe('reset');
      // Playing on works and replaces the bad data.
      store.recordDay('2026-11-30', rounds(2));
      expect(JSON.parse(fake.data.get(STORAGE_KEY) ?? 'null')).toMatchObject({ version: 2 });
    }
  });

  it('upgrades a v1 record on load and writes it back as the current version', () => {
    const fake = new FakeStorage();
    fake.data.set(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        firstPlayed: '2026-11-20',
        days: {
          '2026-11-20': {
            score: 1,
            rounds: [{ answer: 'deep-house', picked: 'deep-house', correct: true }],
          },
        },
        ear: { 'deep-house': { correct: 1, total: 1 } },
      }),
    );
    const store = createProgressStore(localStorageAdapter(() => fake));
    store.load();
    expect(store.status.get().notice).toBe('migrated');
    expect(store.state.get().days['2026-11-20']?.rounds[0]?.hint).toBe(false);
    expect(JSON.parse(fake.data.get(STORAGE_KEY) ?? '{}')).toMatchObject({ version: 2 });
  });

  it('stores nothing identifying: only the progress document under one key', () => {
    const { fake, store } = make();
    store.load();
    store.recordDay('2026-11-30', rounds(3));
    expect([...fake.data.keys()]).toEqual([STORAGE_KEY]);
    const doc = JSON.parse(fake.data.get(STORAGE_KEY) ?? '{}') as Record<string, unknown>;
    expect(Object.keys(doc).sort()).toEqual([
      'days',
      'ear',
      'firstPlayed',
      'likes',
      'taste',
      'version',
    ]);
  });
});
