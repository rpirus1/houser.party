import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatReport, parseFrontMatter, validateContentDir } from './validate-content';

const CONTENT = path.resolve(import.meta.dirname, '../content');
const EXAMPLES = path.join(CONTENT, '_example');

describe('examples', () => {
  it('the valid example set passes and reports its drafts', () => {
    const r = validateContentDir(path.join(EXAMPLES, 'valid'));
    expect(r.issues).toEqual([]);
    expect(r.counts).toEqual({ subgenres: 3, comparisons: 1, tracks: 1 });
    expect(r.drafts.length).toBeGreaterThan(0);
    expect(formatReport(r)).toContain('content OK');
  });

  it('the broken example set fails with readable messages', () => {
    const r = validateContentDir(path.join(EXAMPLES, 'broken'));
    const report = formatReport(r);
    expect(r.issues.length).toBeGreaterThan(0);
    expect(report).toContain('subgenres/example-broken.md');
    expect(report).toContain('dna.tempo: Too big');
    expect(report).toContain('unknown subgenre "no-such-style"');
    expect(report).toContain('not symmetric');
    expect(report).toContain('duplicate track id "dup"');
    expect(report).toContain('content INVALID');
  });

  it('the real content directory passes', () => {
    expect(validateContentDir(CONTENT).issues).toEqual([]);
  });
});

describe('parseFrontMatter', () => {
  it('parses LF and CRLF front-matter', () => {
    expect(parseFrontMatter('---\na: 1\n---\nbody')).toEqual({ data: { a: 1 } });
    expect(parseFrontMatter('---\r\na: 1\r\n---\r\nbody')).toEqual({ data: { a: 1 } });
  });

  it('reports missing or broken front-matter', () => {
    expect(parseFrontMatter('no front matter')).toHaveProperty('error');
    expect(parseFrontMatter('---\na: [unclosed\n---\n')).toHaveProperty('error');
  });
});

describe('validateContentDir on a scratch directory', () => {
  it('reports unparsable files without throwing and ignores _ files', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'houser-content-'));
    try {
      mkdirSync(path.join(root, 'subgenres'));
      mkdirSync(path.join(root, 'tracks'));
      writeFileSync(path.join(root, 'subgenres', 'bad.md'), 'no front matter');
      writeFileSync(path.join(root, 'subgenres', '_ignored.md'), 'no front matter');
      writeFileSync(path.join(root, 'tracks', 'bad.yaml'), 'a: [unclosed');
      writeFileSync(path.join(root, 'tracks', 'empty.yaml'), '');
      const files = validateContentDir(root).issues.map((i) => i.file);
      expect(files).toContain('subgenres/bad.md');
      expect(files).toContain('tracks/bad.yaml');
      expect(files).toContain('tracks/empty.yaml'); // no subgenre "empty"
      expect(files).not.toContain('subgenres/_ignored.md');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
