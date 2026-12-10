import { describe, expect, it } from 'vitest';
import {
  DESKTOP_HEADING,
  MOBILE_HEADING,
  counterLabel,
  nextCard,
  parseProgressVariant,
  pickFocused,
  progressShare,
  steppedShare,
} from './home-listen';

describe('headings', () => {
  it('puts the count from the data into both', () => {
    expect(MOBILE_HEADING(15)).toBe('Swipe through 15 kinds of house.');
    expect(DESKTOP_HEADING(12)).toBe('12 kinds of house. Each has a shape.');
  });
});

describe('pickFocused', () => {
  it('picks the most visible card', () => {
    expect(pickFocused([0.2, 1, 0.1])).toBe(1);
    expect(pickFocused([1, 0.15, 0])).toBe(0);
  });

  it('breaks a tie toward the earlier card, keeps the last focus when nothing shows', () => {
    expect(pickFocused([0.5, 0.5])).toBe(0);
    expect(pickFocused([0, 0, 0], 2)).toBe(2);
    expect(pickFocused([], 0)).toBe(0);
  });
});

describe('nextCard and counterLabel', () => {
  it('advances until the last card, then stops', () => {
    expect(nextCard(0, 3)).toBe(1);
    expect(nextCard(1, 3)).toBe(2);
    expect(nextCard(2, 3)).toBeNull();
    expect(nextCard(0, 0)).toBeNull();
  });

  it('counts from 1', () => {
    expect(counterLabel(0, 15)).toBe('1 / 15');
    expect(counterLabel(14, 15)).toBe('15 / 15');
  });
});

describe('progress (PROTOTYPE variants)', () => {
  it('parses ?p=1…4, defaulting to 1', () => {
    for (const v of ['1', '2', '3', '4']) expect(parseProgressVariant(v)).toBe(v);
    expect(parseProgressVariant(null)).toBe('1');
    expect(parseProgressVariant('5')).toBe('1');
  });

  it('turns the playhead into a share, whole or in steps', () => {
    expect(progressShare(15, 30)).toBe(0.5);
    expect(progressShare(40, 30)).toBe(1);
    expect(progressShare(5, 0)).toBe(0);
    expect(progressShare(-1, 30)).toBe(0);
    expect(steppedShare(14.9, 30, 30)).toBeCloseTo(14 / 30);
    expect(steppedShare(30, 30, 30)).toBe(1);
  });
});
