import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildCards, dailyScoreJobs, renderCard } from './build-og';
import { OG_SIZE, STORY_SIZE, loadBrand } from './og/card';
import { dailyScore } from './og/daily-score';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Width and height from the PNG's IHDR chunk. */
function pngSize(png: Uint8Array): { width: number; height: number } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

const data = { score: 4, total: 5, host: 'houser.test' };
const tmp: string[] = [];
afterAll(() => Promise.all(tmp.map((d) => rm(d, { recursive: true, force: true }))));

describe('renderCard', () => {
  it('returns a PNG of the requested size', async () => {
    for (const size of [OG_SIZE, STORY_SIZE]) {
      const png = await renderCard(dailyScore, data, size);
      expect([...png.slice(0, 8)]).toEqual(PNG_SIGNATURE);
      expect(pngSize(png)).toEqual(size);
    }
  });

  it('is deterministic: the same input gives identical bytes', async () => {
    const a = await renderCard(dailyScore, data, OG_SIZE);
    const b = await renderCard(dailyScore, data, OG_SIZE);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it('changes when the data changes', async () => {
    const a = await renderCard(dailyScore, data, OG_SIZE);
    const b = await renderCard(dailyScore, { ...data, score: 2 }, OG_SIZE);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });
});

describe('brand', () => {
  it('reads the dark tokens from tokens.css', () => {
    const brand = loadBrand();
    expect(brand.surface).toBe('#0b0b10');
    expect(brand.accent).toBe('#b79cff');
  });

  it('fails loudly when a token is missing', () => {
    expect(() => loadBrand('--color-surface: #000;')).toThrow(/--color-surface-raised/);
  });
});

describe('buildCards', () => {
  it('writes 6 score cards and 6 story cards with the right sizes and names', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'houser-og-'));
    tmp.push(dir);
    const jobs = dailyScoreJobs('houser.test');
    const files = await buildCards(dir, jobs);
    expect(files).toHaveLength(12);
    for (let n = 0; n <= 5; n++) {
      const card = await readFile(join(dir, 'og', `daily-score-${n}.png`));
      const story = await readFile(join(dir, 'og', `daily-score-${n}-story.png`));
      expect(pngSize(card)).toEqual(OG_SIZE);
      expect(pngSize(story)).toEqual(STORY_SIZE);
    }
  });
});
