/**
 * Build-time Open Graph cards (W2-06, D10): satori (element tree → SVG) → resvg (SVG → PNG), in
 * Node, before `astro build`. Output goes to `public/og/` (gitignored), so Astro copies it into
 * `dist/` and the Worker serves it as a static asset. Nothing is rendered at runtime.
 *
 *   pnpm tsx scripts/build-og.ts [outDir]
 *
 * Generic on purpose (W2-08 reuses it): `renderCard(template, data, size)` renders any template
 * from `scripts/og/`; `JOBS` is the list of files this site wants. Deterministic: text is turned
 * into paths by satori and resvg loads no system fonts, so the same input gives the same bytes.
 * Fonts come from `@fontsource/inter` in node_modules (no network).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';
import { ROUNDS_PER_DAY } from '../src/core/game';
import { SITE_CARD_NAME, compareCardName, subgenreCardName } from '../src/lib/og';
import { loadOgContent, type OgContent } from './lib/og-content';
import {
  OG_SIZE,
  STORY_SIZE,
  loadBrand,
  loadDisplayFont,
  loadFonts,
  type FontOptions,
  type Brand,
  type CardSize,
  type Template,
} from './og/card';
import { compareCard } from './og/compare';
import { dailyScore } from './og/daily-score';
import { siteCard } from './og/site';
import { subgenreCard } from './og/subgenre';

let shared: Promise<{ brand: Brand; fonts: FontOptions[] }> | undefined;
const assets = () =>
  (shared ??= loadDisplayFont().then((display) => ({
    brand: loadBrand(),
    fonts: [...loadFonts(), display],
  })));

/** Render one card to a resvg image (PNG bytes via `asPng()`, RGBA via `pixels`). */
export async function renderCardImage<D>(template: Template<D>, data: D, size: CardSize) {
  const { brand, fonts } = await assets();
  const svg = await satori(template(data, size, brand), {
    width: size.width,
    height: size.height,
    fonts,
  });
  return new Resvg(svg, {
    fitTo: { mode: 'width', value: size.width },
    font: { loadSystemFonts: false },
  }).render();
}

/** Render one card to PNG bytes. */
export async function renderCard<D>(
  template: Template<D>,
  data: D,
  size: CardSize,
): Promise<Uint8Array> {
  return (await renderCardImage(template, data, size)).asPng();
}

/** One output file: `<name>.png` rendered from a template. */
export interface CardJob {
  name: string;
  size: CardSize;
  render: () => Promise<Uint8Array>;
}

export function job<D>(name: string, template: Template<D>, data: D, size: CardSize): CardJob {
  return { name, size, render: () => renderCard(template, data, size) };
}

/** The 6 score cards at 1200×630 and as 1080×1920 stories (`og/daily-score-<n>[-story].png`). */
export function dailyScoreJobs(host: string): CardJob[] {
  const total = ROUNDS_PER_DAY;
  return Array.from({ length: total + 1 }, (_, score) => [
    job(`og/daily-score-${score}`, dailyScore, { score, total, host }, OG_SIZE),
    job(`og/daily-score-${score}-story`, dailyScore, { score, total, host }, STORY_SIZE),
  ]).flat();
}

/** The default site card, one card per subgenre page and one per comparison page (W2-08). */
export function pageJobs(content: OgContent, host: string): CardJob[] {
  return [
    job(SITE_CARD_NAME, siteCard, { host }, OG_SIZE),
    ...content.subgenres.map((s) =>
      job(subgenreCardName(s.slug), subgenreCard, { ...s, host }, OG_SIZE),
    ),
    ...content.comparisons.map((c) =>
      job(
        compareCardName(c.slug),
        compareCard,
        {
          nameA: c.a.name,
          nameB: c.b.name,
          dnaA: c.a.dna,
          dnaB: c.b.dna,
          summary: c.summary,
          host,
        },
        OG_SIZE,
      ),
    ),
  ];
}

/**
 * The address printed on every card. The cards are made once and shared for a long time, so they
 * carry the real domain even before it serves the site (Ruslan, P-02), not the build's host.
 */
export const CARD_HOST = 'houser.party';

const CONTENT_DIR = fileURLToPath(new URL('../content', import.meta.url));

export const defaultJobs = (): CardJob[] => [
  ...dailyScoreJobs(CARD_HOST),
  ...pageJobs(loadOgContent(CONTENT_DIR), CARD_HOST),
];

/** Render every job into `publicDir/<name>.png`. Returns the files written. */
export async function buildCards(publicDir: string, jobs: CardJob[] = defaultJobs()) {
  const written: string[] = [];
  for (const j of jobs) {
    const file = join(publicDir, `${j.name}.png`);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, await j.render());
    written.push(file);
  }
  return written;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const started = performance.now();
  const out = process.argv[2] ?? fileURLToPath(new URL('../public', import.meta.url));
  const files = await buildCards(out);
  console.log(
    `build-og: wrote ${files.length} cards in ${Math.round(performance.now() - started)} ms`,
  );
}
