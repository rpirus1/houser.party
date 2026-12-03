import { describe, expect, it } from 'vitest';
import { GAME_EPOCH } from './game';
import {
  SHARE_EPOCH,
  dayNumber,
  formatCountdown,
  localDayNumber,
  markersLabel,
  roundKind,
  msUntilNextLocalDay,
  scoreOf,
  sharePath,
  shareLine,
  shareMessage,
  shareText,
  type ShareRound,
} from './share';

const ok: ShareRound = { correct: true, hintUsed: false };
const hinted: ShareRound = { correct: true, hintUsed: true };
const wrong: ShareRound = { correct: false, hintUsed: false };
const wrongHinted: ShareRound = { correct: false, hintUsed: true };

describe('round stickers', () => {
  it('maps each combination to one kind', () => {
    expect(roundKind(ok)).toBe('correct');
    expect(roundKind(hinted)).toBe('hint');
    expect(roundKind(wrong)).toBe('wrong');
    // A hint on a wrong answer is still just wrong.
    expect(roundKind(wrongHinted)).toBe('wrong');
  });

  it('has a text equivalent for screen readers', () => {
    expect(markersLabel([ok, hinted, wrong, wrongHinted])).toBe(
      'Round 1 correct, round 2 correct with hint, round 3 wrong, round 4 wrong',
    );
    expect(markersLabel([])).toBe('');
  });
});

describe('score', () => {
  it('counts correct rounds, hint or not', () => {
    expect(scoreOf([ok, hinted, wrong, wrongHinted, ok])).toBe(3);
    expect(scoreOf([])).toBe(0);
  });
});

describe('day number', () => {
  it('documents the launch epoch and numbers the epoch day #1', () => {
    expect(SHARE_EPOCH).toBe(GAME_EPOCH);
    expect(dayNumber(SHARE_EPOCH)).toBe(1);
    expect(dayNumber('2026-11-02')).toBe(2);
    expect(dayNumber('2026-12-01')).toBe(31);
    expect(dayNumber('2027-11-01')).toBe(366);
  });

  it('is not off by one across a month, year or leap-day boundary', () => {
    expect(dayNumber('2028-03-01') - dayNumber('2028-02-28')).toBe(2);
    expect(dayNumber('2026-12-31') + 1).toBe(dayNumber('2027-01-01'));
  });

  it('flips at local midnight, in whatever zone the test runs', () => {
    const before = new Date(2026, 10, 2, 23, 59, 59, 999); // local time
    const after = new Date(2026, 10, 3, 0, 0, 0, 0); // local time
    expect(localDayNumber(before)).toBe(2);
    expect(localDayNumber(after)).toBe(3);
  });
});

describe('share line', () => {
  it('says it in the first person, one line per score', () => {
    expect([0, 1, 2, 3, 4, 5].map((n) => shareLine(n, 5))).toEqual([
      'Bold choices today.',
      'I got lost in music.',
      'I’m still warming up.',
      'I can hear the house.',
      'My ears went out dancing.',
      'I know my house.',
    ]);
  });
});

describe('share text', () => {
  const rounds = [ok, hinted, wrong, ok, ok];
  const text = shareText({ day: 12, rounds, siteUrl: 'https://houser.party' });

  it('has the two lines of the spec', () => {
    expect(text.split('\n')).toEqual([
      'My ears went out dancing. 4/5 on Houser Daily #12',
      'https://houser.party/daily/share/4',
    ]);
  });

  it('handles an empty and a perfect score', () => {
    const none = shareText({
      day: 1,
      rounds: [wrong, wrong, wrong, wrong, wrong],
      siteUrl: 'https://x.test',
    });
    expect(none).toBe('Bold choices today. 0/5 on Houser Daily #1\nhttps://x.test/daily/share/0');
    const all = shareText({ day: 1, rounds: [ok, ok, ok, ok, ok], siteUrl: 'https://x.test' });
    expect(all).toContain('I know my house. 5/5');
    expect(all.endsWith('/daily/share/5')).toBe(true);
  });

  it('tolerates a trailing slash on the site URL', () => {
    expect(shareText({ day: 1, rounds: [ok], siteUrl: 'https://x.test/' })).toContain(
      '\nhttps://x.test/daily/share/1',
    );
  });

  it('carries no subgenre or track name and no emoji: a fixed line, digits and the URL', () => {
    // The function has no way to receive a name; the output is limited to this shape.
    const body = text.replace(/https:\/\/\S+/, '');
    expect(body).toMatch(/^[A-Za-z’. ]+ \d\/\d on Houser Daily #\d+\n$/u);
    expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it('splits into text and url for navigator.share, and the full text for the clipboard', () => {
    const m = shareMessage({ day: 12, rounds, siteUrl: 'https://houser.party' });
    expect(m.text).toBe('My ears went out dancing. 4/5 on Houser Daily #12');
    expect(m.url).toBe('https://houser.party/daily/share/4');
    expect(m.full).toBe(text);
    expect(m.score).toBe(4);
  });

  it('builds the share-page path', () => {
    expect(sharePath(3)).toBe('/daily/share/3');
  });
});

describe('countdown', () => {
  it('counts to the next local midnight', () => {
    const now = new Date(2026, 10, 2, 22, 30, 15);
    expect(msUntilNextLocalDay(now)).toBe((1 * 3600 + 29 * 60 + 45) * 1000);
  });

  it('is about a day at midnight sharp, never zero', () => {
    const ms = msUntilNextLocalDay(new Date(2026, 10, 2, 0, 0, 0, 0));
    expect(ms).toBeGreaterThanOrEqual(23 * 3600 * 1000);
    expect(ms).toBeLessThanOrEqual(25 * 3600 * 1000); // DST days
  });

  it('formats as hours and minutes, rounding up so it never reads 0 while time remains', () => {
    expect(formatCountdown(5_400_000)).toBe('1 h 30 min');
    expect(formatCountdown(30 * 60_000)).toBe('30 min');
    expect(formatCountdown(1000)).toBe('1 min');
    expect(formatCountdown(0)).toBe('0 min');
    expect(formatCountdown(3_600_000)).toBe('1 h 0 min');
  });
});
