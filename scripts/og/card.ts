/**
 * The generic part of the OG pipeline (W2-06, D10): what a template is, plus brand tokens and
 * fonts. W2-08 adds templates for subgenre and compare pages by writing a new file in this folder
 * and registering it in `scripts/build-og.ts`; nothing here knows about the daily game.
 *
 * Templates are plain functions that return a satori element tree. They are written with the
 * tiny `h()` helper instead of JSX, so the script needs no React transform (it runs under tsx).
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type satori from 'satori';
import subsetFont from 'subset-font';

export type Node = Parameters<typeof satori>[0];
export type Style = Record<string, string | number>;

export interface CardSize {
  readonly width: number;
  readonly height: number;
}

/** 1200×630: the Open Graph / Twitter large card. */
export const OG_SIZE: CardSize = { width: 1200, height: 630 };
/** 1080×1920: 9:16, for Instagram Stories (BRIEF §13). */
export const STORY_SIZE: CardSize = { width: 1080, height: 1920 };

/** A template turns data and a size into an element tree. Pure, so output is deterministic. */
export type Template<D> = (data: D, size: CardSize, brand: Brand) => Node;

/** Element helper: `h('div', { display: 'flex' }, 'text' | child …)`. */
export function h(type: string, style: Style, ...children: (Node | string)[]): Node {
  return {
    type,
    key: null,
    props: { style, children: children.length === 1 ? children[0] : children },
  } as unknown as Node;
}

// ------------------------------------------------------------------------------------ brand

export interface Brand {
  readonly surface: string;
  readonly surfaceRaised: string;
  readonly surfaceOverlay: string;
  readonly border: string;
  readonly text: string;
  readonly textMuted: string;
  readonly accent: string;
  readonly onAccent: string;
  /** Flyer colours (P-02): the panels and their ink. */
  readonly paper: string;
  readonly pink: string;
  readonly green: string;
  readonly ink: string;
  readonly inkMuted: string;
  readonly fontFamily: string;
  /** The display face (Bricolage Grotesque, condensed, 800), loaded by `loadDisplayFont`. */
  readonly displayFamily: string;
}

const TOKENS_URL = new URL('../../src/styles/tokens.css', import.meta.url);

/** Read `--color-<name>: #hex;` from tokens.css, so a re-skin there reaches the cards (D10). */
export function loadBrand(css: string = readFileSync(TOKENS_URL, 'utf8')): Brand {
  const color = (name: string): string => {
    const m = new RegExp(String.raw`--color-${name}:\s*(#[0-9a-fA-F]{3,8})\s*;`).exec(css);
    if (!m?.[1]) throw new Error(`tokens.css has no --color-${name}`);
    return m[1];
  };
  return {
    surface: color('surface'),
    surfaceRaised: color('surface-raised'),
    surfaceOverlay: color('surface-overlay'),
    border: color('border'),
    text: color('text'),
    textMuted: color('text-muted'),
    accent: color('accent'),
    onAccent: color('on-accent'),
    paper: color('paper'),
    pink: color('pink'),
    green: color('green'),
    ink: color('ink'),
    inkMuted: color('ink-muted'),
    fontFamily: FONT_FAMILY,
    displayFamily: DISPLAY_FAMILY,
  };
}

// ------------------------------------------------------------------------------------ fonts

export const FONT_FAMILY = 'Inter';
export const DISPLAY_FAMILY = 'Houser Display';
const require = createRequire(import.meta.url);

export type FontOptions = NonNullable<Parameters<typeof satori>[1]['fonts']>[number];

/**
 * Inter (OFL 1.1), bundled by `@fontsource/inter`: read from node_modules, no network at build.
 * satori reads `.woff` / TTF / OTF, not `.woff2`.
 */
export function loadFonts(): FontOptions[] {
  return ([400, 700, 800] as const).map((weight) => ({
    name: FONT_FAMILY,
    weight,
    style: 'normal' as const,
    data: readFileSync(
      require.resolve(`@fontsource/inter/files/inter-latin-${weight}-normal.woff`),
    ),
  }));
}

/**
 * The site's display face for the cards: Bricolage Grotesque (OFL 1.1) from
 * `@fontsource-variable/bricolage-grotesque`, pinned to one static instance (weight 800, width
 * 75%, optical size 96: the big condensed headings) and written as TrueType, which satori reads
 * (it cannot read woff2 or vary axes). Made in memory at build time; same input, same bytes.
 */
export async function loadDisplayFont(): Promise<FontOptions> {
  const pkg = dirname(require.resolve('@fontsource-variable/bricolage-grotesque/package.json'));
  const src = readFileSync(join(pkg, 'files', 'bricolage-grotesque-latin-standard-normal.woff2'));
  const ttf = await subsetFont(src, '', {
    targetFormat: 'truetype',
    keepAllGlyphs: true,
    variationAxes: { wdth: 75, opsz: 96, wght: 800 },
  });
  return { name: DISPLAY_FAMILY, weight: 800, style: 'normal', data: ttf };
}

/** Image element helper (satori places it like an `<img>`). */
export function img(src: string, width: number, height: number, style: Style = {}): Node {
  return {
    type: 'img',
    key: null,
    props: { src, width, height, style: { width, height, ...style } },
  } as unknown as Node;
}
