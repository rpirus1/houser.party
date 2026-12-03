/**
 * One-off: outlines the footer wordmark "houser" in the display face (Bricolage Grotesque, 800,
 * width 75%) to public/images/wordmark.svg, so the footer draws it the same on every device,
 * whether or not the web font has loaded (it is `font-display: optional`; a phone that missed it
 * drew a wide fallback that ran off the screen). satori turns the text into paths.
 *
 *   pnpm tsx scripts/build-wordmark.ts
 *
 * Prints the proportions the footer CSS needs (`.site-footer__mark`). The SVG is committed;
 * nothing here runs at build time.
 */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import satori from 'satori';
import { loadDisplayFont } from './og/card';

const SIZE = 1000;
const font = await loadDisplayFont();

/** The glyph paths' bounding box (control points included: a safe bound). */
function bounds(svg: string) {
  const ds = [...svg.matchAll(/<path[^>]* d="([^"]+)"/g)].map((m) => m[1] ?? '');
  const nums = ds.flatMap((d) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number));
  const xs = nums.filter((_, i) => i % 2 === 0);
  const ys = nums.filter((_, i) => i % 2 === 1);
  return { ds, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

const render = (text: string) =>
  satori(
    {
      type: 'div',
      key: null,
      props: {
        style: {
          display: 'flex',
          fontFamily: font.name,
          fontSize: SIZE,
          lineHeight: 1,
          letterSpacing: -0.02 * SIZE,
        },
        children: text,
      },
    } as unknown as Parameters<typeof satori>[0],
    { width: 6 * SIZE, height: 2 * SIZE, fonts: [font] },
  );

const word = bounds(await render('houser'));
// "x" has a flat top at the x-height (round letters overshoot it).
const x = bounds(await render('x'));

const w = Math.ceil(word.x1 - word.x0);
const h = Math.ceil(word.y1 - word.y0);
const svg =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${Math.floor(word.x0)} ${Math.floor(word.y0)} ${w} ${h}">` +
  word.ds.map((d) => `<path d="${d}"/>`).join('') +
  `</svg>\n`;
await writeFile(fileURLToPath(new URL('../public/images/wordmark.svg', import.meta.url)), svg);

const r = (n: number) => Math.round(n * 10000) / 10000;
console.log(`wrote public/images/wordmark.svg (${(svg.length / 1024).toFixed(1)} KB)`);
console.log(`aspect (w / h): ${w} / ${h}`);
console.log(`x-height top, from the top, as a share of h: ${r((x.y0 - word.y0) / h)}`);
console.log(`baseline, from the top, as a share of h: ${r((x.y1 - word.y0) / h)}`);
