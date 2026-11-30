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
import { siteHost } from '../src/lib/site-config';
import { ROUNDS_PER_DAY } from '../src/core/game';
import {
  OG_SIZE,
  STORY_SIZE,
  loadBrand,
  loadFonts,
  type Brand,
  type CardSize,
  type Template,
} from './og/card';
import { dailyScore } from './og/daily-score';

let shared: { brand: Brand; fonts: ReturnType<typeof loadFonts> } | undefined;
const assets = () => (shared ??= { brand: loadBrand(), fonts: loadFonts() });

/** Render one card to PNG bytes. */
export async function renderCard<D>(
  template: Template<D>,
  data: D,
  size: CardSize,
): Promise<Uint8Array> {
  const { brand, fonts } = assets();
  const svg = await satori(template(data, size, brand), {
    width: size.width,
    height: size.height,
    fonts,
  });
  const png = new Resvg(svg, {
    fitTo: { mode: 'width', value: size.width },
    font: { loadSystemFonts: false },
  }).render();
  return png.asPng();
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

export const defaultJobs = (): CardJob[] => dailyScoreJobs(siteHost());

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
