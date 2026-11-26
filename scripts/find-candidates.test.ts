import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { trackFileSchema } from '../src/core/content-schema';
import { validateContentDir } from './validate-content';
import { formatSummary, run } from './find-candidates';
import type { DeezerApi } from './lib/candidates';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A copy of the valid example content set, so the real `content/` is never touched. */
function contentCopy(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'houser-find-'));
  dirs.push(dir);
  cpSync(path.resolve(import.meta.dirname, '../content/_example/valid'), dir, { recursive: true });
  return dir;
}

const api: DeezerApi = {
  searchArtists: (name) =>
    Promise.resolve([
      { id: [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 100000, 7), name, nb_fan: 1 },
    ]),
  artistTop: (id) =>
    Promise.resolve(
      Array.from({ length: 6 }, (_, i) => ({
        id: id * 100 + i,
        title: `Track ${id}-${i}`,
        duration: 300,
        preview: 'p',
        readable: true,
      })),
    ),
  track: (id) =>
    Promise.resolve({
      id,
      title: `Track ${id}`,
      isrc: `GBAYE${String(id).padStart(7, '0')}`,
      duration: 300,
      preview: 'p',
      readable: true,
      bpm: 120,
      artist: { name: `Artist ${id}` },
    }),
};

describe('run', () => {
  it('writes valid track files, stays valid across the whole content set, and is idempotent', async () => {
    const contentDir = contentCopy();
    const first = await run({ contentDir, limit: 4, dryRun: false, api });
    expect(first.written.length).toBeGreaterThan(0);

    const file = path.join(contentDir, 'tracks', `${first.written[0]}.yaml`);
    const parsed = trackFileSchema.parse(parseYaml(readFileSync(file, 'utf8')));
    expect(parsed.tracks).toHaveLength(4);
    const added = parsed.tracks.filter((t) => t.id !== 'example-track-1');
    expect(added.every((t) => t.status === 'candidate' && t.labels.length === 0)).toBe(true);
    expect(parsed.tracks[0]?.id).toBe('example-track-1'); // existing entry kept first, untouched
    expect(validateContentDir(contentDir).issues).toEqual([]);

    const before = readFileSync(file, 'utf8');
    const second = await run({ contentDir, limit: 4, dryRun: false, api });
    expect(second.written).toEqual([]);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('dry run writes nothing', async () => {
    const contentDir = contentCopy();
    const r = await run({ contentDir, limit: 4, dryRun: true, api });
    expect(r.written).toEqual([]);
    expect(existsSync(path.join(contentDir, 'tracks', 'example-b.yaml'))).toBe(false);
    expect(formatSummary(r, true)).toContain('Dry run');
  });

  it('keeps hand-curated entries when it re-runs with a higher limit', async () => {
    const contentDir = contentCopy();
    const first = await run({ contentDir, limit: 2, dryRun: false, api });
    const slug = first.written[0] as string;
    const file = path.join(contentDir, 'tracks', `${slug}.yaml`);
    const doc = parseYaml(readFileSync(file, 'utf8')) as { tracks: { status: string }[] };
    doc.tracks = doc.tracks.map((t, i) => ({
      ...t,
      status: i === 0 ? 'approved' : i === 1 ? 'rejected' : t.status,
    }));
    writeFileSync(file, JSON.stringify(doc)); // JSON is valid YAML
    await run({ contentDir, limit: 3, slugs: [slug], dryRun: false, api });
    const after = trackFileSchema.parse(parseYaml(readFileSync(file, 'utf8')));
    expect(after.tracks.map((t) => t.status)).toEqual([
      'approved',
      'rejected',
      'candidate',
      'candidate',
    ]);
  });

  it('rejects an unknown --subgenre', async () => {
    await expect(
      run({ contentDir: contentCopy(), slugs: ['nope'], limit: 2, dryRun: true, api }),
    ).rejects.toThrow(/unknown subgenre/);
  });

  it('prints a shortfall report', async () => {
    const r = await run({ contentDir: contentCopy(), limit: 4, dryRun: true, api });
    expect(formatSummary(r, true)).toMatch(/SHORTFALL/);
  });
});
