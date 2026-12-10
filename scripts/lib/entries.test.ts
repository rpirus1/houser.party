import { describe, expect, it } from 'vitest';
import { assertEntriesIntact, changedEntries, trackBlocks } from './entries';

const A = `  - id: a\n    title: A\n    status: approved\n`;
const B = `  - id: b\n    title: 'B: x'\n    status: candidate\n`;
const C = `  - id: c\n    title: C\n    status: candidate\n`;
const file = (...blocks: string[]) => `# header\ntracks:\n${blocks.join('')}`;

describe('existing entries', () => {
  it('splits a file into blocks by id', () => {
    expect([...trackBlocks(file(A, B)).keys()]).toEqual(['a', 'b']);
  });
  it('accepts appended entries and a changed position', () => {
    expect(changedEntries(file(A, B), file(B, A, C))).toEqual([]);
    expect(() => assertEntriesIntact('x', file(A, B), file(A, B, C))).not.toThrow();
  });
  it('refuses an entry that changed by a single character, or vanished', () => {
    expect(changedEntries(file(A, B), file(A, B.replace("'B: x'", 'B: x')))).toEqual(['b']);
    expect(changedEntries(file(A, B), file(A))).toEqual(['b']);
    expect(() => assertEntriesIntact('deep-house', file(A, B), file(A))).toThrow(
      /1 existing entry would change \(b\)/,
    );
  });
  it('ignores a before-text with no entries (a new file)', () => {
    expect(changedEntries('', file(A))).toEqual([]);
  });
});
