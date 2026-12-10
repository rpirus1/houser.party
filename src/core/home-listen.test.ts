import { describe, expect, it } from 'vitest';
import {
  DESKTOP_HEADING,
  HEADING_OPTIONS,
  counterLabel,
  mobileHeading,
  mobileHeadings,
  nextCard,
  parseHeadingOption,
  pickFocused,
} from './home-listen';

describe('heading options (PROTOTYPE)', () => {
  it('parses a, c1, c2, c3 and falls back to a', () => {
    expect(HEADING_OPTIONS).toEqual(['a', 'c1', 'c2', 'c3']);
    for (const o of HEADING_OPTIONS) expect(parseHeadingOption(o)).toBe(o);
    expect(parseHeadingOption('C2')).toBe('c2');
    expect(parseHeadingOption(null)).toBe('a');
    expect(parseHeadingOption('')).toBe('a');
    expect(parseHeadingOption('b')).toBe('a');
  });

  it('puts the count from the data into every option', () => {
    expect(mobileHeading('a', 15)).toBe('15 kinds of house. Swipe to hear each one.');
    expect(mobileHeading('c1', 15)).toBe('Swipe through 15 kinds of house.');
    expect(mobileHeading('c2', 12)).toBe('12 kinds of house. Sound on, then swipe.');
    expect(mobileHeading('c3', 9)).toBe('Hear 9 kinds of house, one swipe at a time.');
    expect(DESKTOP_HEADING(15)).toBe('15 kinds of house. Each has a shape.');
    expect(mobileHeadings(3)).toEqual({
      a: '3 kinds of house. Swipe to hear each one.',
      c1: 'Swipe through 3 kinds of house.',
      c2: '3 kinds of house. Sound on, then swipe.',
      c3: 'Hear 3 kinds of house, one swipe at a time.',
    });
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
