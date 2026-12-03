import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { buildCards, dailyScoreJobs, pageJobs, renderCard, renderCardImage } from './build-og';
import { loadOgContent } from './lib/og-content';
import { compareCard } from './og/compare';
import { subgenreCard } from './og/subgenre';
import { OG_SIZE, STORY_SIZE, loadBrand } from './og/card';
import { dailyScore } from './og/daily-score';
import { STORY_STICKERS, stickerSlot } from '../src/lib/story-card';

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
  it('reads the tokens from tokens.css, flyer colours included', () => {
    expect(brand.surface).toBe('#14110f');
    expect(brand.accent).toBe('#ff6fa8');
    expect(brand.green).toBe('#9be88b');
    expect(brand.paper).toBe('#efe4d2');
    expect(brand.ink).toBe('#14110f');
  });

  it('fails loudly when a token is missing', () => {
    expect(() => loadBrand('--color-surface: #000;')).toThrow(/--color-surface-raised/);
  });
});

describe('story sticker strip (D56)', () => {
  const { left, top, size, gap } = STORY_STICKERS;
  const strip = [left, top, left + 5 * size + 4 * gap, top + size] as const;

  it('stays empty on the built background, for the result screen to draw into', async () => {
    const img = await renderCardImage(dailyScore, data, STORY_SIZE);
    expect(blank(img.pixels, img.width, ...strip)).toBe(true);
  });

  it('is where the stickers land when the card draws them', async () => {
    const rounds = ['wrong', 'wrong', 'correct', 'wrong', 'hint'] as const;
    const img = await renderCardImage(dailyScore, { ...data, rounds }, STORY_SIZE);
    const px = img.pixels;
    for (let i = 0; i < 5; i++) {
      const { x, y, size: s } = stickerSlot(i);
      // Each slot holds ink (the sticker's outline); the gap between slots does not.
      expect(blank(px, img.width, x, y, x + s, y + s)).toBe(false);
    }
  });
});

describe('buildCards', () => {
  it(
    'writes 6 score cards and 6 story cards with the right sizes and names',
    { timeout: 60_000 },
    async () => {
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
    },
  );
});

// ------------------------------------------------------------------------------ W2-08 page cards

const CONTENT = fileURLToPath(new URL('../content', import.meta.url));
const content = loadOgContent(CONTENT, true);
const brand = loadBrand();

type Img = Awaited<ReturnType<typeof renderCardImage>>;

/**
 * True when no pixel in the rectangle is ink. The cards are flat panel colours under paper grain
 * (D56), and the grain only darkens a little, while text is near-black ink: a pixel whose every
 * channel is under 80 is text (or art) that overflowed into the band.
 * `px` is the RGBA buffer, read once: `img.pixels` copies 3 MB on every access.
 */
function blank(px: Buffer, width: number, x0: number, y0: number, x1: number, y1: number) {
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 4;
      if (Math.max(px[i] ?? 0, px[i + 1] ?? 0, px[i + 2] ?? 0) < 80) return false;
    }
  return true;
}

/**
 * Guard bands that real content never touches: the margins of the text side, the gap under the
 * logo, the gap above the address, and the strip between the text column and the corner print.
 */
function expectNoOverflow(img: Img) {
  const px = img.pixels;
  const free = (x0: number, y0: number, x1: number, y1: number) =>
    blank(px, img.width, x0, y0, x1, y1);
  expect(free(0, 0, 700, 40)).toBe(true); // top margin
  expect(free(0, 600, 700, 630)).toBe(true); // bottom margin
  expect(free(0, 0, 44, 630)).toBe(true); // left margin
  expect(free(0, 112, 700, 124)).toBe(true); // under the logo
  expect(free(0, 528, 700, 538)).toBe(true); // above the address
  expect(free(664, 130, 780, 520)).toBe(true); // between text and print
}

const pageJobsFor = (host: string) => pageJobs(content, host);

describe('page cards (W2-08)', () => {
  it('registers the site card, one per subgenre and one per comparison, named for the pages', () => {
    const names = pageJobsFor('houser.test').map((j) => j.name);
    expect(names).toContain('og/site');
    expect(content.subgenres.length).toBeGreaterThanOrEqual(15);
    expect(content.comparisons.length).toBeGreaterThanOrEqual(10);
    for (const s of content.subgenres) expect(names).toContain(`og/subgenre-${s.slug}`);
    for (const c of content.comparisons) expect(names).toContain(`og/compare-${c.slug}`);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toHaveLength(1 + content.subgenres.length + content.comparisons.length);
  });

  it('skips `_` parked files and, without drafts, anything not reviewed', () => {
    expect(content.comparisons.some((c) => c.slug.startsWith('_'))).toBe(false);
    const reviewedOnly = loadOgContent(CONTENT, false);
    expect(reviewedOnly.subgenres.length).toBeLessThanOrEqual(content.subgenres.length);
    expect(reviewedOnly.comparisons.length).toBeLessThanOrEqual(content.comparisons.length);
  });

  it('renders 1200×630 PNGs, byte-identical on a second run', { timeout: 30_000 }, async () => {
    const jobs = pageJobsFor('houser.test').filter((j) =>
      ['og/site', 'og/subgenre-deep-house', 'og/compare-deep-house-vs-tech-house'].includes(j.name),
    );
    expect(jobs).toHaveLength(3);
    for (const j of jobs) {
      const a = await j.render();
      const b = await j.render();
      expect(pngSize(a)).toEqual(OG_SIZE);
      expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    }
  });

  it('draws different cards for different subgenres', async () => {
    const [x, y] = content.subgenres;
    if (!x || !y) throw new Error('need two subgenres');
    const render = (s: typeof x) => renderCard(subgenreCard, { ...s, host: 'h' }, OG_SIZE);
    expect(Buffer.from(await render(x)).equals(Buffer.from(await render(y)))).toBe(false);
  });

  it('keeps every real subgenre card inside its guard bands', { timeout: 60_000 }, async () => {
    for (const s of content.subgenres) {
      expectNoOverflow(await renderCardImage(subgenreCard, { ...s, host: 'houser.test' }, OG_SIZE));
    }
  });

  it('keeps every real comparison card inside its guard bands', { timeout: 60_000 }, async () => {
    for (const c of content.comparisons) {
      expectNoOverflow(
        await renderCardImage(
          compareCard,
          {
            nameA: c.a.name,
            nameB: c.b.name,
            dnaA: c.a.dna,
            dnaB: c.b.dna,
            summary: c.summary,
            host: 'houser.test',
          },
          OG_SIZE,
        ),
      );
    }
  });

  it(
    'copes with far longer names and summaries than the real content has',
    { timeout: 30_000 },
    async () => {
      const long = 'Extraordinarily Long Subgenre Name With (Several) Qualifiers Attached';
      const summary = 'Word '.repeat(60).trim() + '.';
      const dna = content.subgenres[0]?.dna;
      if (!dna) throw new Error('need a subgenre');
      expectNoOverflow(
        await renderCardImage(
          subgenreCard,
          {
            name: long,
            dna,
            bpm_min: 100,
            bpm_max: 140,
            era: '1980s onward, then again',
            summary,
            host: 'houser.test',
          },
          OG_SIZE,
        ),
      );
      expectNoOverflow(
        await renderCardImage(
          compareCard,
          { nameA: long, nameB: long, dnaA: dna, dnaB: dna, summary, host: 'houser.test' },
          OG_SIZE,
        ),
      );
    },
  );
});
