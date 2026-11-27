/**
 * One-off: renders the PWA icons in public/icons from the mark in public/favicon.svg (W2-09).
 *
 *   pnpm tsx scripts/build-icons.ts
 *
 * Uses Playwright's Chromium (already a devDependency) so no image library is added. The mark is
 * a placeholder until the brand is final: re-run this script after replacing public/favicon.svg.
 * The PNGs are committed; nothing here runs at build time.
 *
 * Colours are the dark-first tokens in src/styles/tokens.css (surface, accent).
 */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const SURFACE = '#0b0b10';
const ACCENT = '#b79cff';

/** name → [pixel size, mark size as a share of the icon]. Maskable keeps the mark inside the 80% safe zone. */
const ICONS: Record<string, [number, number]> = {
  'icon-192.png': [192, 0.62],
  'icon-512.png': [512, 0.62],
  'icon-maskable-512.png': [512, 0.5],
  'apple-touch-icon.png': [180, 0.62],
};

const svg = await readFile(new URL('../public/favicon.svg', import.meta.url), 'utf8');
// Keep only the path data: the file's own <style> switches black/white by colour scheme.
const pathData = svg.match(/<path\s+d="([^"]+)"/g)?.map((p) => p.replace(/^<path\s+d="|"$/g, ''));
if (!pathData?.length) throw new Error('No <path> found in public/favicon.svg');

const browser = await chromium.launch();
try {
  for (const [name, [size, share]] of Object.entries(ICONS)) {
    const mark = Math.round(size * share);
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(
      `<body style="margin:0;background:${SURFACE};display:grid;place-items:center;width:${size}px;height:${size}px">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="${mark}" height="${mark}" fill="${ACCENT}">
          ${pathData.map((d) => `<path d="${d}"/>`).join('')}
        </svg></body>`,
    );
    await page.screenshot({
      path: fileURLToPath(new URL(`../public/icons/${name}`, import.meta.url)),
    });
    await page.close();
    console.log(`wrote public/icons/${name} (${size}×${size})`);
  }
} finally {
  await browser.close();
}
