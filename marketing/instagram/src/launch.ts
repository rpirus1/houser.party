/**
 * The six launch posts (MKT-01) as one 3240 × 2880 canvas: a 3 × 2 profile grid of 1080 × 1440
 * (3:4) tiles. The renderer slices it, so a Star that crosses a seam lines up exactly on the grid.
 *
 * Columns are the three features (Daily, Compare, Learn); rows are the two waves of posts.
 * Instagram shows the newest post top left, so the posting order runs from the bottom right
 * (post 1) to the top left (post 6). Stars only cross vertical seams inside a row: a later post
 * shifts the grid by one, and only horizontal neighbours stay neighbours (see brand-kit.md).
 */
import { loadOgContent, type CardSubgenre } from '../../../scripts/lib/og-content';
import { C, TONES, page, pair, panel, placeAt, qSticker, star, sticker, type Tone } from './kit';

export const TILE = { width: 1080, height: 1440 } as const;
export const CANVAS = { width: 3 * TILE.width, height: 2 * TILE.height } as const;

export interface Tile {
  /** Posting order: 1 goes up first and ends bottom right. */
  post: number;
  col: 0 | 1 | 2;
  row: 0 | 1;
  tone: Tone;
  slug: string;
}

export const TILES: readonly Tile[] = [
  { post: 6, col: 0, row: 0, tone: 'paper', slug: 'daily-hook' },
  { post: 5, col: 1, row: 0, tone: 'green', slug: 'compare-soulful-garage' },
  { post: 4, col: 2, row: 0, tone: 'pink', slug: 'learn-sound-dna' },
  { post: 3, col: 0, row: 1, tone: 'green', slug: 'daily-score' },
  { post: 2, col: 1, row: 1, tone: 'pink', slug: 'compare-deep-tech' },
  { post: 1, col: 2, row: 1, tone: 'dark', slug: 'learn-15-styles' },
];

const PAD = 88;
const W = TILE.width;
const H = TILE.height;
/** Top-left corner of a tile on the canvas. */
const at = (col: number, _row: number) => ({ x: col * W, y: 0 });

const text = (x: number, y: number, w: number, style: string, content: string) =>
  `<div class="abs" style="left:${x}px;top:${y}px;width:${w}px;${style}">${content}</div>`;

const eyebrow = (x: number, y: number, tone: Tone, label: string, align = 'left') =>
  text(
    x,
    y,
    W - 2 * PAD,
    `color:${TONES[tone].muted};text-align:${align}`,
    `<p class="eyebrow">${label}</p>`,
  );

const headline = (size: number, stretch: number, colour: string, extra = '') =>
  `font-family:'Houser Display';font-weight:800;font-size:${size}px;font-stretch:${stretch}%;line-height:.86;letter-spacing:-.03em;color:${colour};${extra}`;

/** The compare legend: A solid, B dashed, both in the body ink. */
function key(
  x: number,
  y: number,
  a: string,
  b: string,
  inks: { a: string; b: string; both: string },
  align: 'left' | 'right' = 'left',
) {
  const sw = (fill: string, dashed: boolean) =>
    `<span style="display:inline-block;width:44px;height:44px;border-radius:50%;background:${fill};border:4px ${dashed ? 'dashed' : 'solid'} ${C.ink};vertical-align:middle;margin-right:18px"></span>`;
  const row = (fill: string, dashed: boolean, label: string) =>
    `<div style="display:flex;align-items:center;gap:0;justify-content:${align === 'right' ? 'flex-end' : 'flex-start'};font:700 40px/1 Inter;color:${C.ink};margin-top:18px">${sw(fill, dashed)}${label}</div>`;
  return text(
    x,
    y,
    W - 2 * PAD,
    '',
    row(inks.a, false, a) + row(inks.b, true, b) + row(inks.both, false, 'What they share'),
  );
}

const bySlug = (subs: readonly CardSubgenre[], slug: string): CardSubgenre => {
  const s = subs.find((x) => x.slug === slug);
  if (!s) throw new Error(`no reviewed subgenre "${slug}"`);
  return s;
};

const shortName = (name: string) =>
  name
    .replace(/ \(Classic\)$/, '')
    .replace(/ house$/i, '')
    .replace('Disco / Nu-Disco', 'Nu-disco');

/** The launch canvas as an HTML document. */
export function launchHtml(contentDir: string): string {
  const { subgenres } = loadOgContent(contentDir, false);
  const get = (slug: string) => bySlug(subgenres, slug);
  const deep = get('deep-house');
  const tech = get('tech-house');
  const soulful = get('soulful-house');
  const garage = get('uk-garage');
  const afro = get('afro-house');

  const rows: string[][] = [[], []];
  for (const t of TILES) rows[t.row]?.push(panel(t.col * W, 0, W, H, t.tone));
  let parts = rows[0] as string[];

  // ---- A1 · post 6 · paper · Daily hook. The hero: deep house Star with the "?" sticker,
  // hanging past the top and into B1, as on the home page.
  {
    const { x, y } = at(0, 0);
    parts.push(
      placeAt(
        x + 1010,
        y + 380,
        1500,
        star(deep.dna, { body: C.ink, print: C.pink, shadow: C.green, offset: 14 }),
      ),
    );
    parts.push(qSticker(x + 640, y + 700, 210));
    parts.push(eyebrow(x + PAD, y + 96, 'paper', 'Houser Daily'));
    parts.push(
      text(
        x + PAD,
        y + 930,
        960,
        headline(178, 76, C.ink, 'white-space:nowrap'),
        'Five tracks.<br>Name the house.',
      ),
    );
    parts.push(
      text(
        x + PAD,
        y + 1300,
        860,
        `font:800 34px Inter;color:${C.ink}`,
        'New every day · houser.party',
      ),
    );
  }

  // ---- B1 · post 5 · green · Compare: soulful vs UK garage. Overprint low right, into C1.
  {
    const { x, y } = at(1, 0);
    parts.push(
      placeAt(
        x + 860,
        y + 1110,
        1120,
        pair(soulful.dna, garage.dna, {
          a: C.pink,
          b: C.paper,
          both: C.ink,
          line: C.ink,
          stroke: 3.5,
        }),
      ),
    );
    parts.push(
      text(
        x + 470,
        y + 96,
        W - 470 - PAD,
        `color:${C.inkMuted};text-align:right`,
        '<p class="eyebrow">Compare</p>',
      ),
    );
    parts.push(
      text(
        x + 440,
        y + 176,
        W - 440 - PAD,
        headline(132, 76, C.ink, 'text-align:right'),
        'One foot<br>steady,<br>one foot<br>skipping.',
      ),
    );
    parts.push(
      key(x + PAD, y + 1060, 'Soulful house', 'UK garage', { a: C.pink, b: C.paper, both: C.ink }),
    );
  }

  // ---- C1 · post 4 · pink · Learn: Sound DNA, a labelled Star.
  {
    const { x, y } = at(2, 0);
    parts.push(eyebrow(x + PAD, y + 96, 'pink', 'Sound DNA · Afro house'));
    parts.push(
      placeAt(
        x + 525,
        y + 640,
        990,
        star(afro.dna, {
          body: C.ink,
          print: C.green,
          shadow: C.paper,
          labels: { name: C.ink, value: C.ink, lead: C.ink, grid: 'rgba(20,17,15,.35)' },
        }),
      ),
    );
    parts.push(
      text(
        x + 300,
        y + 1110,
        W - 300 - PAD,
        headline(136, 78, C.ink, 'text-align:right'),
        'Every style has a shape.',
      ),
    );
  }

  parts = rows[1] as string[];

  // ---- A2 · post 3 · green · Daily: the score you share.
  {
    const { x, y } = at(0, 1);
    parts.push(eyebrow(x + PAD, y + 96, 'green', 'Houser Daily · your score'));
    parts.push(text(x + PAD - 10, y + 150, 900, headline(560, 75, C.ink, 'line-height:1'), '4/5'));
    const kinds = ['correct', 'correct', 'hint', 'wrong', 'correct'] as const;
    kinds.forEach((k, i) => parts.push(placeAt(x + PAD + 80 + i * 172, y + 820, 150, sticker(k))));
    parts.push(
      text(x + PAD, y + 960, 760, headline(112, 80, C.ink), 'Your ears have been out dancing.'),
    );
  }

  // ---- B2 · post 2 · pink · Compare: deep vs tech. Overprint low left, into A2.
  {
    const { x, y } = at(1, 1);
    parts.push(
      placeAt(
        x + 230,
        y + 1170,
        1240,
        pair(deep.dna, tech.dna, { a: C.paper, b: C.green, both: C.ink, line: C.ink, stroke: 3.5 }),
      ),
    );
    parts.push(eyebrow(x + PAD, y + 96, 'pink', 'Compare'));
    parts.push(text(x + PAD, y + 170, W - 2 * PAD, headline(220, 75, C.ink), 'Deep or tech?'));
    parts.push(
      text(
        x + PAD,
        y + 400,
        W - 2 * PAD,
        `font:700 62px/1.15 Inter;color:${C.ink}`,
        'Same club, different rooms.',
      ),
    );
    parts.push(
      key(
        x + PAD,
        y + 1030,
        'Deep house',
        'Tech house',
        { a: C.paper, b: C.green, both: C.ink },
        'right',
      ),
    );
  }

  // ---- C2 · post 1 · dark · Learn: all 15 styles, one Star each.
  {
    const { x, y } = at(2, 1);
    parts.push(eyebrow(x + PAD, y + 96, 'dark', 'Learn'));
    parts.push(
      text(
        x + PAD,
        y + 170,
        W - 2 * PAD,
        headline(150, 76, C.text),
        `${subgenres.length} styles.<br>One shape each.`,
      ),
    );
    const cols = 5;
    const cell = (W - 2 * 56) / cols;
    subgenres.forEach((s, i) => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const cx = x + 56 + cell * (c + 0.5);
      const cy = y + 620 + r * 270;
      const green = i % 2 === 1;
      parts.push(
        placeAt(
          cx,
          cy,
          250,
          star(s.dna, {
            body: C.paper,
            print: green ? C.green : C.pink,
            shadow: green ? C.pink : C.green,
            offset: 14,
          }),
        ),
      );
      parts.push(
        text(
          cx - cell / 2,
          cy + 112,
          cell,
          `font:600 24px/1.1 Inter;letter-spacing:.04em;text-transform:uppercase;color:${C.textMuted};text-align:center`,
          shortName(s.name),
        ),
      );
    });
  }

  const row = (r: number) =>
    `<div class="abs" style="left:0;top:${r * H}px;width:${CANVAS.width}px;height:${H}px;overflow:hidden">${(rows[r] ?? []).join('\n')}</div>`;
  return page(CANVAS.width, CANVAS.height, row(0) + row(1));
}
