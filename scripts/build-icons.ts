/**
 * One-off: renders the favicon and PWA icons from the brand mark (src/core/brand-mark.ts, D55).
 *
 *   pnpm tsx scripts/build-icons.ts
 *
 * Writes public/favicon.svg (the mark, transparent), public/favicon.ico (16 and 32 px PNGs in an
 * ICO, for browsers and crawlers that ask for /favicon.ico) and the app icons in public/icons
 * (the mark on the page colour). Uses Playwright's Chromium (already a devDependency), so no image
 * library is added. The files are committed; nothing here runs at build time. Re-run it after
 * changing the mark or the colours.
 */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { markSvg } from '../src/core/brand-mark';

/** tokens.css: --color-surface, --color-pink, --color-green. */
const SURFACE = '#14110f';
const PINK = '#ff6fa8';
const GREEN = '#9be88b';

/** name → [pixel size, mark size as a share of the icon]. Maskable keeps the mark inside the 80% safe zone. */
const ICONS: Record<string, [number, number]> = {
  'icon-192.png': [192, 0.66],
  'icon-512.png': [512, 0.66],
  'icon-maskable-512.png': [512, 0.52],
  'apple-touch-icon.png': [180, 0.66],
};
/** Favicon sizes packed into favicon.ico. */
const ICO_SIZES = [16, 32];

const out = (path: string) => fileURLToPath(new URL(`../public/${path}`, import.meta.url));

/** An ICO file holding PNG images. */
function icoOf(images: { size: number; png: Uint8Array }[]): Uint8Array {
  const header = 6 + 16 * images.length;
  const total = header + images.reduce((n, i) => n + i.png.length, 0);
  const buf = new Uint8Array(total);
  const view = new DataView(buf.buffer);
  view.setUint16(2, 1, true); // type: icon
  view.setUint16(4, images.length, true);
  let offset = header;
  images.forEach(({ size, png }, i) => {
    const e = 6 + 16 * i;
    view.setUint8(e, size >= 256 ? 0 : size);
    view.setUint8(e + 1, size >= 256 ? 0 : size);
    view.setUint16(e + 4, 1, true); // colour planes
    view.setUint16(e + 6, 32, true); // bits per pixel
    view.setUint32(e + 8, png.length, true);
    view.setUint32(e + 12, offset, true);
    buf.set(png, offset);
    offset += png.length;
  });
  return buf;
}

const favicon = markSvg({ body: PINK, shadow: GREEN });
await writeFile(out('favicon.svg'), `${favicon}\n`);
console.log('wrote public/favicon.svg');

const browser = await chromium.launch();
try {
  const shot = async (svg: string, size: number, transparent: boolean) => {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    const sized = svg.replace(
      '<svg ',
      `<svg width="${size}" height="${size}" style="display:block" `,
    );
    await page.setContent(`<body style="margin:0;background:transparent">${sized}</body>`);
    const png = await page.screenshot({ omitBackground: transparent });
    await page.close();
    return new Uint8Array(png);
  };

  for (const [name, [size, scale]] of Object.entries(ICONS)) {
    const svg = markSvg({ body: PINK, shadow: GREEN, background: SURFACE, scale });
    await writeFile(out(`icons/${name}`), await shot(svg, size, false));
    console.log(`wrote public/icons/${name} (${size}×${size})`);
  }

  const images = [];
  for (const size of ICO_SIZES) images.push({ size, png: await shot(favicon, size, true) });
  await writeFile(out('favicon.ico'), icoOf(images));
  console.log(`wrote public/favicon.ico (${ICO_SIZES.join(', ')} px)`);
} finally {
  await browser.close();
}
