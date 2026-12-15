import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { printSpec } from '../src/core/dna-shape';
import { PLAYLISTS } from '../src/lib/playlists';
import { coverSvg, dnaOf } from './build-playlist-covers';

const ROOT = join(import.meta.dirname, '..');

describe('playlist covers (H-03)', () => {
  it('each playlist has a unique id, a Spotify link without tracking, and a committed cover', () => {
    expect(new Set(PLAYLISTS.map((p) => p.id)).size).toBe(PLAYLISTS.length);
    for (const p of PLAYLISTS) {
      expect(p.url).toMatch(/^https:\/\/open\.spotify\.com\/playlist\/[A-Za-z0-9]+$/);
      expect(existsSync(join(ROOT, 'src/assets/playlists', `${p.id}.png`)), p.id).toBe(true);
    }
  });

  it('each cover draws a real subgenre Star, with a different print per cover', () => {
    const prints = new Set<string>();
    for (const p of PLAYLISTS) {
      const dna = dnaOf(p.cover.subgenre);
      const svg = coverSvg(dna, p.cover);
      expect(svg).toMatch(/^<svg [^>]*width="1000" height="1000"/);
      expect(svg).not.toMatch(/NaN|undefined/);
      prints.add(printSpec(dna).motif);
    }
    expect(prints.size).toBe(PLAYLISTS.length);
  });
});
