import { describe, expect, it } from 'vitest';
import { isValidDate, localDate, nearestDate } from './date';

describe('localDate', () => {
  it('uses local calendar fields, not UTC', () => {
    // Local constructor: 23:59 on 5 March, whatever the machine's zone is.
    expect(localDate(new Date(2026, 2, 5, 23, 59))).toBe('2026-03-05');
    expect(localDate(new Date(2026, 2, 6, 0, 1))).toBe('2026-03-06');
  });

  it('pads month and day', () => {
    expect(localDate(new Date(2026, 0, 2, 12))).toBe('2026-01-02');
  });
});

describe('isValidDate', () => {
  it('accepts real dates only', () => {
    expect(isValidDate('2026-02-28')).toBe(true);
    expect(isValidDate('2026-02-30')).toBe(false);
    expect(isValidDate('26-02-28')).toBe(false);
    expect(isValidDate('')).toBe(false);
  });
});

describe('nearestDate', () => {
  const dates = ['2026-11-10', '2026-11-11', '2026-11-20'];
  it('picks the closest date', () => {
    expect(nearestDate(dates, '2026-11-12')).toBe('2026-11-11');
    expect(nearestDate(dates, '2026-12-31')).toBe('2026-11-20');
    expect(nearestDate(dates, '2026-01-01')).toBe('2026-11-10');
  });
  it('prefers the earlier date on a tie', () => {
    expect(nearestDate(['2026-11-10', '2026-11-14'], '2026-11-12')).toBe('2026-11-10');
  });
  it('ignores bad entries and handles an empty list', () => {
    expect(nearestDate(['nope', '2026-11-10'], '2026-11-12')).toBe('2026-11-10');
    expect(nearestDate([], '2026-11-12')).toBeNull();
    expect(nearestDate(dates, 'bad')).toBeNull();
  });
});
