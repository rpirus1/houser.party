/**
 * Renders the Instagram kit (MKT-01) to PNG: the six launch posts, the avatar options and the
 * profile grid preview. The art is HTML and inline SVG from `marketing/instagram/src/` (the site's
 * tokens, fonts and Star geometry); Playwright's Chromium (already a devDependency) screenshots it,
 * so no image library is added. Nothing here runs at build time; the PNGs are committed.
 *
 *   pnpm tsx scripts/build-instagram.ts [--html]
 *
 * `--html` also writes each source document next to its PNGs (`*.html`, gitignored) to open in a
 * browser while editing.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from '@playwright/test';
import { AVATARS, avatarHtml } from '../marketing/instagram/src/avatar';
import { CANVAS, TILE, TILES, launchHtml } from '../marketing/instagram/src/launch';
import { profileHtml, PROFILE } from '../marketing/instagram/src/profile';

const OUT = fileURLToPath(new URL('../marketing/instagram/', import.meta.url));
const CONTENT = fileURLToPath(new URL('../content', import.meta.url));
const keepHtml = process.argv.includes('--html');

async function load(page: Page, html: string, width: number, height: number, name: string) {
  if (keepHtml) await writeFile(`${OUT}${name}.html`, html);
  await page.setViewportSize({ width, height });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
}

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
await mkdir(`${OUT}posts`, { recursive: true });
await mkdir(`${OUT}avatar`, { recursive: true });

// Launch posts: one canvas, sliced into tiles, so the art lines up across seams.
await load(page, launchHtml(CONTENT), CANVAS.width, CANVAS.height, 'launch');
const full = await page.screenshot({ type: 'png' });
await writeFile(`${OUT}launch-canvas.png`, full);
const tiles: { post: number; png: string }[] = [];
for (const t of TILES) {
  const png = await page.screenshot({
    type: 'png',
    clip: { x: t.col * TILE.width, y: t.row * TILE.height, width: TILE.width, height: TILE.height },
  });
  const file = `posts/post-${t.post}-${t.slug}.png`;
  await writeFile(`${OUT}${file}`, png);
  tiles.push({ post: t.post, png: `data:image/png;base64,${Buffer.from(png).toString('base64')}` });
  console.log(`wrote marketing/instagram/${file}`);
}

// Avatar options, 1080 × 1080.
const avatars: string[] = [];
for (const a of AVATARS) {
  await load(page, avatarHtml(a), 1080, 1080, `avatar-${a.id}`);
  const png = await page.screenshot({ type: 'png' });
  await writeFile(`${OUT}avatar/avatar-${a.id}.png`, png);
  avatars.push(`data:image/png;base64,${Buffer.from(png).toString('base64')}`);
  console.log(`wrote marketing/instagram/avatar/avatar-${a.id}.png`);
}

// The profile mock: each avatar option above the grid as it will look after post 6.
await load(page, profileHtml(avatars, tiles), PROFILE.width, PROFILE.height, 'grid-preview');
await writeFile(`${OUT}grid-preview.png`, await page.screenshot({ type: 'png', fullPage: true }));
console.log('wrote marketing/instagram/grid-preview.png');

await browser.close();
