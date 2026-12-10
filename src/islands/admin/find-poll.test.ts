import { describe, expect, it } from 'vitest';
import { POLL_FLAG, POLL_MS, pollInterval } from './find-poll';

describe('the Find-candidates poll interval', () => {
  it('is 15 s in production', () => {
    expect(POLL_MS).toBe(15_000);
    expect(pollInterval({})).toBe(15_000);
    expect(pollInterval(undefined)).toBe(15_000);
  });
  it('can be shortened by a test, but not to a busy loop or by a non-number', () => {
    expect(pollInterval({ [POLL_FLAG]: 300 })).toBe(300);
    expect(pollInterval({ [POLL_FLAG]: 5 })).toBe(15_000);
    expect(pollInterval({ [POLL_FLAG]: '300' })).toBe(15_000);
    expect(pollInterval({ [POLL_FLAG]: Infinity })).toBe(15_000);
  });
});
