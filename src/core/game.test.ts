import { describe, expect, it } from 'vitest';
import { FIXTURE_SUBGENRES } from './fixtures/subgenres';
import {
  FIXTURE_TRACKS,
  INELIGIBLE_FIXTURE_TRACKS,
  SPARSE_FIXTURE_TRACKS,
} from './fixtures/tracks';
import {
  BALANCE_MAX_PER_WINDOW,
  BALANCE_WINDOW_DAYS,
  DIFFICULTY_RAMP,
  GAME_EPOCH,
  GameInputError,
  OPTIONS_PER_ROUND,
  REPEAT_WINDOW_DAYS,
  ROUNDS_PER_DAY,
  addDays,
  balanceCap,
  chooseDistractors,
  daysBetween,
  dnaDistance,
  eligibleTracks,
  generateDay,
  generateRange,
  type GameInput,
  type GameSubgenre,
  type GameTrack,
  type GeneratedDay,
} from './game';
import { seededRng, shuffle } from './seed';

const INPUT: GameInput = { tracks: FIXTURE_TRACKS, subgenres: FIXTURE_SUBGENRES };
const FROM = '2027-01-01';
const DAYS = 60;
const BY_SLUG = new Map(FIXTURE_SUBGENRES.map((s) => [s.slug, s]));
const sg = (slug: string) => BY_SLUG.get(slug) as GameSubgenre;

const isLinked = (a: string, b: string, keys: readonly ('related' | 'often_confused')[]) =>
  keys.some((k) => sg(a)[k].includes(b) || sg(b)[k].includes(a));

const range = generateRange(FROM, DAYS, INPUT);

describe('dates', () => {
  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(daysBetween('2027-01-01', '2027-03-02')).toBe(60);
  });

  it('rejects malformed and impossible dates', () => {
    for (const bad of ['2027-1-01', '2027-02-30', 'tomorrow', '']) {
      expect(() => addDays(bad, 1)).toThrow(GameInputError);
    }
  });
});

describe('eligibleTracks', () => {
  it('keeps D17-eligible tracks with a known answer, sorted by id, deduplicated', () => {
    const dup: GameTrack = { ...(FIXTURE_TRACKS[0] as GameTrack), title: 'duplicate' };
    const eligible = eligibleTracks([...FIXTURE_TRACKS, dup], FIXTURE_SUBGENRES);
    expect(eligible).toHaveLength(FIXTURE_SUBGENRES.length * 6);
    const ids = eligible.map((e) => e.track.id);
    expect(ids).toEqual([...ids].sort());
    for (const bad of INELIGIBLE_FIXTURE_TRACKS) expect(ids).not.toContain(bad.id);
    expect(eligible.find((e) => e.track.id === 'fixture-deep-house-1')?.answer).toBe('deep-house');
  });
});

describe('balanceCap', () => {
  it('is the normal cap when supply allows, and the smallest feasible cap otherwise', () => {
    expect(balanceCap(18)).toBe(BALANCE_MAX_PER_WINDOW);
    expect(balanceCap(17)).toBe(3);
    expect(balanceCap(5)).toBe(7);
    expect(balanceCap(0)).toBe(ROUNDS_PER_DAY * BALANCE_WINDOW_DAYS);
  });
});

describe('determinism', () => {
  it('same date and input give identical JSON', () => {
    const a = generateDay(FROM, INPUT);
    const b = generateDay(FROM, INPUT);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('does not depend on the order of tracks or subgenres', () => {
    const rng = seededRng('order');
    const shuffled: GameInput = {
      tracks: shuffle(rng, FIXTURE_TRACKS),
      subgenres: shuffle(rng, FIXTURE_SUBGENRES),
    };
    expect(JSON.stringify(generateRange(FROM, 10, shuffled))).toBe(
      JSON.stringify(range.slice(0, 10)),
    );
  });

  it('day N does not depend on when the range starts (build date)', () => {
    const later = generateRange(addDays(FROM, 20), 10, INPUT);
    expect(JSON.stringify(later)).toBe(JSON.stringify(range.slice(20, 30)));
  });

  it('different dates give different games', () => {
    const days = new Set(range.map((d) => JSON.stringify(d.game.rounds)));
    expect(days.size).toBe(DAYS);
  });

  it('generateRange matches generateDay with the threaded history', () => {
    const history = generateRange(GAME_EPOCH, daysBetween(GAME_EPOCH, FROM), INPUT).map(
      (d) => d.game,
    );
    expect(generateDay(FROM, { ...INPUT, history })).toEqual(range[0]);
  });

  it('starts at `from` when it is before the epoch, and ignores later history', () => {
    const early = generateRange('2026-01-01', 3, INPUT);
    expect(early.map((d) => d.game.date)).toEqual(['2026-01-01', '2026-01-02', '2026-01-03']);
    const future = range.map((d) => d.game);
    expect(generateRange('2026-01-01', 3, { ...INPUT, history: future })).toEqual(early);
    expect(generateRange(FROM, 0, INPUT)).toEqual([]);
  });
});

describe('60 fixture days: properties', () => {
  it('every day has 5 rounds, the difficulty ramp and no warnings', () => {
    expect(range.map((d) => d.game.date)).toEqual(
      Array.from({ length: DAYS }, (_, i) => addDays(FROM, i)),
    );
    for (const { game, warnings } of range) {
      expect(game.version).toBe(1);
      expect(game.rounds.map((r) => r.difficulty)).toEqual(DIFFICULTY_RAMP);
      expect(warnings).toEqual([]);
    }
  });

  it('options are 4 unique known slugs including the answer; answers match D17', () => {
    const answers = new Map(
      eligibleTracks(FIXTURE_TRACKS, FIXTURE_SUBGENRES).map((e) => [e.track.id, e.answer]),
    );
    for (const { game } of range) {
      for (const r of game.rounds) {
        expect(r.options).toHaveLength(OPTIONS_PER_ROUND);
        expect(new Set(r.options).size).toBe(OPTIONS_PER_ROUND);
        expect(r.options).toContain(r.answer);
        for (const o of r.options) expect(BY_SLUG.has(o)).toBe(true);
        expect(answers.get(r.trackId)).toBe(r.answer);
        expect(sg(r.answer).cues).toContain(r.hint);
      }
    }
  });

  it('no two rounds on a day share an answer or a track', () => {
    for (const { game } of range) {
      expect(new Set(game.rounds.map((r) => r.answer)).size).toBe(ROUNDS_PER_DAY);
      expect(new Set(game.rounds.map((r) => r.trackId)).size).toBe(ROUNDS_PER_DAY);
    }
  });

  it(`no track repeats within ${REPEAT_WINDOW_DAYS} days`, () => {
    const last = new Map<string, number>();
    range.forEach(({ game }, day) => {
      for (const r of game.rounds) {
        const prev = last.get(r.trackId);
        if (prev !== undefined) expect(day - prev).toBeGreaterThan(REPEAT_WINDOW_DAYS);
        last.set(r.trackId, day);
      }
    });
  });

  it('the balance cap holds in every 7-day window', () => {
    const cap = balanceCap(FIXTURE_SUBGENRES.length);
    for (let i = 0; i + BALANCE_WINDOW_DAYS <= DAYS; i++) {
      const counts = new Map<string, number>();
      for (const { game } of range.slice(i, i + BALANCE_WINDOW_DAYS)) {
        for (const r of game.rounds) counts.set(r.answer, (counts.get(r.answer) ?? 0) + 1);
      }
      expect(Math.max(...counts.values())).toBeLessThanOrEqual(cap);
      // 35 answers over 17 subgenres: at most one subgenre needs the third slot.
      expect(
        [...counts.values()].filter((c) => c > BALANCE_MAX_PER_WINDOW).length,
      ).toBeLessThanOrEqual(1);
    }
  });

  it('every subgenre is the answer at least once a fortnight', () => {
    for (let i = 0; i + 14 <= DAYS; i += 14) {
      const seen = new Set(
        range.slice(i, i + 14).flatMap((d) => d.game.rounds.map((r) => r.answer)),
      );
      expect(seen.size).toBe(FIXTURE_SUBGENRES.length);
    }
  });

  it('easy rounds use far, unrelated distractors; hard rounds use often_confused first', () => {
    let easyDistance = 0;
    let hardDistance = 0;
    let easyN = 0;
    let hardN = 0;
    for (const { game } of range) {
      for (const r of game.rounds) {
        const distractors = r.options.filter((o) => o !== r.answer);
        const confused = new Set(
          FIXTURE_SUBGENRES.filter((s) => isLinked(r.answer, s.slug, ['often_confused'])).map(
            (s) => s.slug,
          ),
        );
        const d = distractors.map((o) => dnaDistance(sg(r.answer).dna, sg(o).dna));
        if (r.difficulty === 'easy') {
          for (const o of distractors)
            expect(isLinked(r.answer, o, ['related', 'often_confused'])).toBe(false);
          easyDistance += d.reduce((a, b) => a + b, 0);
          easyN += d.length;
        } else if (r.difficulty === 'medium') {
          const related = distractors.filter((o) => isLinked(r.answer, o, ['related']));
          const hasRelated = FIXTURE_SUBGENRES.some(
            (s) => s.slug !== r.answer && isLinked(r.answer, s.slug, ['related']),
          );
          if (hasRelated) expect(related).toHaveLength(1);
          else expect(distractors.filter((o) => confused.has(o))).toHaveLength(1);
        } else {
          const fromConfused = distractors.filter((o) => confused.has(o)).length;
          expect(fromConfused).toBe(Math.min(3, confused.size));
          hardDistance += d.reduce((a, b) => a + b, 0);
          hardN += d.length;
        }
      }
    }
    expect(easyDistance / easyN).toBeGreaterThan(hardDistance / hardN + 0.5);
  });

  it('copies track metadata and provider ids into the round', () => {
    const r = range[0]?.game.rounds[0];
    expect(r?.title).toMatch(/^Fixture /);
    expect(r?.artist).toBe('Fixture Artist');
    expect(r?.providers).toEqual({});
  });
});

describe('chooseDistractors', () => {
  const tiny: GameSubgenre[] = ['a', 'b', 'c', 'd', 'e'].map((slug, i) => ({
    slug,
    dna: { tempo: i * 2, groove: 5, percussion: 5, melody: 10 - i * 2, vocals: 5, energy: 5 },
    cues: [],
    related: slug === 'a' ? ['b'] : slug === 'b' ? ['a'] : [],
    often_confused: slug === 'a' ? ['c', 'd'] : slug === 'c' || slug === 'd' ? ['a'] : [],
  }));
  const a = tiny[0] as GameSubgenre;

  it('falls back to related or near subgenres when too few are unrelated (easy)', () => {
    const out = chooseDistractors(a, tiny, 'easy', seededRng('t'));
    expect(out).toHaveLength(3);
    expect(out).toContain('e');
  });

  it('medium uses the nearest confused subgenre when there is no related one', () => {
    const noRelated = tiny.map((s) => ({ ...s, related: [] }));
    const out = chooseDistractors(
      noRelated[0] as GameSubgenre,
      noRelated,
      'medium',
      seededRng('t'),
    );
    // c is nearer to a than d; the other two come from the unrelated b and e.
    expect(out[0]).toBe('c');
    expect([...out].sort()).toEqual(['b', 'c', 'e']);
  });

  it('hard fills with the nearest DNA after often_confused', () => {
    const out = chooseDistractors(a, tiny, 'hard', seededRng('t'));
    expect(out.slice(0, 2).sort()).toEqual(['c', 'd']);
    expect(out[2]).toBe('b');
  });
});

describe('sparse catalogues', () => {
  const sparse: GameInput = { tracks: SPARSE_FIXTURE_TRACKS, subgenres: FIXTURE_SUBGENRES };

  it('6 tracks over 4 subgenres still give 60 valid days, with warnings', () => {
    const days: GeneratedDay[] = generateRange(FROM, DAYS, sparse);
    expect(days).toHaveLength(DAYS);
    for (const { game, warnings } of days) {
      expect(game.rounds).toHaveLength(ROUNDS_PER_DAY);
      expect(new Set(game.rounds.map((r) => r.trackId)).size).toBe(ROUNDS_PER_DAY);
      for (const r of game.rounds) {
        expect(new Set(r.options).size).toBe(OPTIONS_PER_ROUND);
        expect(r.options).toContain(r.answer);
      }
      // 4 answerable subgenres for 5 rounds: one answer repeats every day.
      expect(warnings.map((w) => w.code)).toContain('duplicate-answer');
      for (const w of warnings) expect(w.date).toBe(game.date);
    }
    const codes = new Set(days.flatMap((d) => d.warnings.map((w) => w.code)));
    expect(codes).toEqual(
      new Set(['duplicate-answer', 'repeat-window-relaxed', 'balance-relaxed']),
    );
  });

  it('with enough subgenres but few tracks, relaxes the repeat window before answers repeat', () => {
    const tracks = FIXTURE_SUBGENRES.slice(0, 8).map((s): GameTrack => ({
      id: `t-${s.slug}`,
      labels: [{ subgenre: s.slug, confidence: 1, source: 'curator' }],
    }));
    const days = generateRange(FROM, 5, { tracks, subgenres: FIXTURE_SUBGENRES });
    for (const { game, warnings } of days) {
      expect(new Set(game.rounds.map((r) => r.answer)).size).toBe(ROUNDS_PER_DAY);
      expect(warnings.map((w) => w.code)).not.toContain('duplicate-answer');
    }
    // Day 2 must reuse 2 of the 3 tracks left over... it reuses the least recently used ones.
    expect(days[1]?.warnings.map((w) => w.code)).toContain('repeat-window-relaxed');
  });

  it('throws only below 5 eligible tracks or 4 subgenres, or on bad arguments', () => {
    const four = { tracks: SPARSE_FIXTURE_TRACKS.slice(0, 4), subgenres: FIXTURE_SUBGENRES };
    expect(() => generateDay(FROM, four)).toThrow(/at least 5 eligible tracks \(got 4\)/);
    expect(() =>
      generateDay(FROM, { tracks: FIXTURE_TRACKS, subgenres: FIXTURE_SUBGENRES.slice(0, 3) }),
    ).toThrow(/at least 4 subgenres/);
    expect(() => generateDay('2027-13-01', INPUT)).toThrow(GameInputError);
    expect(() => generateRange(FROM, -1, INPUT)).toThrow(/non-negative/);
    expect(() => generateDay(FROM, sparse)).not.toThrow();
  });

  it('hint is null for a subgenre without cues', () => {
    const subgenres = FIXTURE_SUBGENRES.map((s) => ({ ...s, cues: [] }));
    const day = generateDay(FROM, { tracks: FIXTURE_TRACKS, subgenres });
    for (const r of day.game.rounds) expect(r.hint).toBeNull();
  });
});
