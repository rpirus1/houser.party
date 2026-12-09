import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { KnownTracks } from '../../../scripts/lib/candidates';
import type { Track } from '../../core/content-schema';
import { buildExistingIndex, lightOverviewRow, scanTracks } from './known-index';
import { buildOverviewRow, parseFile } from './snapshot';
import { readTracks } from './yaml-edit';

const DIR = path.resolve(__dirname, '../../../content/tracks');
const files = new Map(
  readdirSync(DIR)
    .filter((f) => f.endsWith('.yaml') && !f.startsWith('_'))
    .sort()
    .map((f) => [f.slice(0, -'.yaml'.length), readFileSync(path.join(DIR, f), 'utf8')]),
);
const names = new Map([...files.keys()].map((s) => [s, s]));

// Parsed once: the old rule's cost is the very thing being replaced.
const parsed = new Map(
  [...files].map(([slug, text]) => {
    const tracks = readTracks(parseFile(slug, text));
    const known = new KnownTracks();
    for (const t of tracks) known.add(t);
    return [slug, { known, tracks }] as const;
  }),
);

/** The rule the index replaces: a Document parse of every file, `KnownTracks` per file. */
function oldFindExisting(probe: {
  deezerId?: number | undefined;
  isrc?: string | undefined;
  artist: string;
  title: string;
}) {
  const asTrack = {
    id: '',
    title: probe.title,
    artist_display: probe.artist,
    providers: {
      ...(probe.deezerId !== undefined ? { deezer_id: probe.deezerId } : {}),
      ...(probe.isrc ? { isrc: probe.isrc } : {}),
    },
    labels: [],
    status: 'candidate',
  } as Track;
  for (const [slug, { known, tracks }] of parsed) {
    if (!known.has(asTrack)) continue;
    const hit = tracks.find(
      (t) =>
        (probe.deezerId !== undefined && t.providers.deezer_id === probe.deezerId) ||
        (probe.isrc && t.providers.isrc === probe.isrc) ||
        (t.title === probe.title && t.artist_display === probe.artist),
    );
    return { slug, status: hit?.status ?? 'candidate' };
  }
  return undefined;
}

describe('scanTracks', () => {
  it('reads the same tracks as the full parse, for every real file', () => {
    expect(files.size).toBeGreaterThan(5);
    for (const [slug, text] of files) {
      const full = readTracks(parseFile(slug, text));
      const light = scanTracks(text);
      expect(
        light.map((t) => ({ ...t, labels: t.labels })),
        slug,
      ).toEqual(
        full.map((t) => ({
          id: t.id,
          title: t.title,
          artist: t.artist_display,
          ...(t.providers.deezer_id !== undefined ? { deezerId: t.providers.deezer_id } : {}),
          ...(t.providers.itunes_id !== undefined ? { itunesId: t.providers.itunes_id } : {}),
          ...(t.providers.isrc ? { isrc: t.providers.isrc } : {}),
          status: t.status,
          labels: t.labels.map((l) => ({
            subgenre: l.subgenre,
            confidence: l.confidence,
            source: l.source,
          })),
        })),
      );
    }
  });

  it('unquotes single and double quoted values and ignores CRLF', () => {
    const text =
      'tracks:\r\n  - id: a\r\n    title: \'It\'\'s: here\'\r\n    artist_display: "Zoë \\"Z\\""\r\n    status: approved\r\n';
    expect(scanTracks(text)).toMatchObject([
      { id: 'a', title: "It's: here", artist: 'Zoë "Z"', status: 'approved' },
    ]);
  });
});

describe('lightOverviewRow', () => {
  it('gives the same summary as the full parse, for every real file', () => {
    for (const [slug, text] of files) {
      expect(lightOverviewRow(slug, text, names), slug).toEqual(
        buildOverviewRow(slug, text, names),
      );
    }
  });
});

describe('buildExistingIndex', () => {
  const index = buildExistingIndex(files);

  it('answers like the old file-by-file check for every track of the real files', () => {
    let n = 0;
    for (const [slug, text] of files) {
      for (const t of readTracks(parseFile(slug, text))) {
        const probes = [
          { deezerId: t.providers.deezer_id, artist: 'x', title: 'y' },
          ...(t.providers.isrc ? [{ isrc: t.providers.isrc, artist: 'x', title: 'y' }] : []),
          { artist: t.artist_display, title: t.title },
          { deezerId: t.providers.deezer_id, artist: t.artist_display, title: t.title },
        ];
        for (const p of probes) {
          expect(index.find(p), `${slug}/${t.id}`).toEqual(oldFindExisting(p));
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(100);
  });

  it('knows every id, and nothing it was not given', () => {
    const all = [...files].flatMap(([s, x]) => readTracks(parseFile(s, x)).map((t) => t.id));
    expect([...index.ids].sort()).toEqual([...new Set(all)].sort());
    expect(index.find({ deezerId: 1, artist: 'Nobody', title: 'Nothing' })).toBeUndefined();
  });

  it('matches a release of the same song (edit, feat. credits) in the same file as the old rule', () => {
    const [slug, text] = [...files][0] as [string, string];
    const first = scanTracks(text)[0] as { artist: string; title: string; status: string };
    const p = { artist: first.artist, title: `${first.title} (Radio Edit)` };
    // Same file as before. The status is now the matched track's own; the old rule said
    // "candidate" for a match that was not an exact title, which hid that it was approved.
    expect(index.find(p)).toEqual({ slug, status: first.status });
    expect(index.find(p)?.slug).toBe(oldFindExisting(p)?.slug);
  });
});

describe('CPU budget (the Workers free plan allows about 10 ms per request)', () => {
  it('a search with 15 hits over the real files stays under 15 ms', () => {
    // Warm up the JIT once, as a warm isolate would be; then measure the best of a few runs.
    buildExistingIndex(files);
    const hits = Array.from({ length: 15 }, (_, i) => ({
      deezerId: 900_000 + i,
      artist: `Artist ${i}`,
      title: `Title ${i}`,
    }));
    const times = [0, 1, 2, 3, 4].map(() => {
      const t0 = performance.now();
      const index = buildExistingIndex(files);
      for (const h of hits) index.find(h);
      return performance.now() - t0;
    });
    const best = Math.min(...times);
    console.info(`search index over ${files.size} files, 15 hits: best ${best.toFixed(1)} ms`);
    expect(best).toBeLessThan(15);
  });

  it('the overview of every file stays under 15 ms', () => {
    for (const [s, x] of files) lightOverviewRow(s, x, names);
    const times = [0, 1, 2, 3, 4].map(() => {
      const t0 = performance.now();
      for (const [s, x] of files) lightOverviewRow(s, x, names);
      return performance.now() - t0;
    });
    const best = Math.min(...times);
    console.info(`overview over ${files.size} files: best ${best.toFixed(1)} ms`);
    expect(best).toBeLessThan(15);
  });
});
