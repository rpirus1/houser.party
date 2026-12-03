/**
 * Score card for the daily game (W2-06, restyled for P-02 in D56): the flyer frame on green, the
 * brand Star cut by the top-right corner, a giant "4/5", the player's first-person line and the
 * round stickers (src/components/stickers.ts, the same ones the result screen shows).
 *
 *  - Story, 1080×1920: the background the result screen shares. The cards are made once per
 *    score, so the sticker strip (`STORY_STICKERS`) is left empty and the result screen draws the
 *    player's own rounds into it, in order (src/lib/story-card.ts). Logo, text and address keep
 *    clear of the top and bottom ~250 px, where Instagram lays its own controls over a story.
 *  - Link card, 1200×630: the `og:image` of the 6 static share pages (`/daily/share/0…5`, D10,
 *    PLAN C11). It only knows the score, so it shows the wins first as checks, then crosses.
 */
import { MARK } from '../../src/core/brand-mark';
import { shareLine } from '../../src/core/share';
import { stickerSvg, type StickerKind } from '../../src/components/stickers';
import { STORY_STICKERS, stickerSlot } from '../../src/lib/story-card';
import { starSvg, svgUri } from './art';
import { h, img, type Brand, type Node, type Template } from './card';
import { STORY_LAYOUT, flyer, lockup, toneColours } from './frame';

export interface DailyScoreData {
  score: number;
  total: number;
  /** The address, e.g. `houser.party`. */
  host: string;
  /** Story only: draw these stickers into the strip (tests and previews; the build leaves it empty). */
  rounds?: readonly StickerKind[];
}

/** Score-only rounds: the wins as checks, then the rest as crosses. */
export const scoreRounds = (score: number, total: number): StickerKind[] =>
  Array.from({ length: total }, (_, i) => (i < score ? 'correct' : 'wrong'));

const stickerImg = (kind: StickerKind, size: number, brand: Brand, style = {}): Node =>
  img(
    svgUri(stickerSvg(kind, { ink: brand.ink, fill: brand.pink, paper: brand.paper })),
    size,
    size,
    style,
  );

function scoreBlock(data: DailyScoreData, brand: Brand, score: number, of: number): Node {
  return h(
    'div',
    { display: 'flex', alignItems: 'flex-end', fontFamily: brand.displayFamily, lineHeight: 0.82 },
    h(
      'div',
      { display: 'flex', fontSize: score, letterSpacing: -score * 0.03 },
      String(data.score),
    ),
    h(
      'div',
      { display: 'flex', fontSize: of, marginBottom: score * 0.04, marginLeft: of * 0.04 },
      `/${data.total}`,
    ),
  );
}

function line(data: DailyScoreData, brand: Brand, size: number, width: number, top: number): Node {
  return h(
    'div',
    {
      display: 'flex',
      fontFamily: brand.displayFamily,
      fontSize: size,
      lineHeight: 0.95,
      width,
      marginTop: top,
    },
    shareLine(data.score, data.total),
  );
}

// --------------------------------------------------------------------------------------- story

const STORY_PAD = STORY_LAYOUT.pad;
/** The story's text ends this far above the sticker strip. */
const ABOVE_STICKERS = 56;

const story: Template<DailyScoreData> = (data, size, brand) => {
  const { shadow } = toneColours('green', brand);
  const art = starSvg(MARK.dna, { body: brand.ink, print: brand.pink, shadow });
  const contentBottom = size.height - STORY_PAD;
  const content = h(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'flex-end',
      flexGrow: 1,
      paddingBottom: contentBottom - (STORY_STICKERS.top - ABOVE_STICKERS),
    },
    lockup(brand, 'green', STORY_LAYOUT.logo),
    h(
      'div',
      { display: 'flex', fontSize: 34, fontWeight: 800, letterSpacing: 5.4, marginTop: 56 },
      'HOUSER DAILY',
    ),
    h('div', { display: 'flex', marginTop: 28 }, scoreBlock(data, brand, 500, 230)),
    line(data, brand, 118, 860, 40),
  );
  const stickers = (data.rounds ?? []).map((kind, i) => {
    const { x, y, size: s } = stickerSlot(i);
    return stickerImg(kind, s, brand, { position: 'absolute', left: x, top: y });
  });
  const ctaTop = STORY_STICKERS.top + STORY_STICKERS.size + 52;
  const cta = h(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      position: 'absolute',
      left: STORY_STICKERS.left,
      top: ctaTop,
      gap: 8,
    },
    h('div', { display: 'flex', fontSize: 44, fontWeight: 700 }, 'Can you name the house?'),
    h('div', { display: 'flex', fontSize: 40, fontWeight: 800 }, `${data.host}/daily`),
  );
  return flyer(
    size,
    brand,
    {
      tone: 'green',
      art: { svg: art, size: 1300, top: 330, right: 420 },
      logo: false,
      layout: STORY_LAYOUT,
      overlay: [...stickers, cta],
    },
    content,
  );
};

// ----------------------------------------------------------------------------------- link card

const linkCard: Template<DailyScoreData> = (data, size, brand) => {
  const { shadow } = toneColours('green', brand);
  const art = starSvg(MARK.dna, { body: brand.ink, print: brand.pink, shadow });
  const rounds = scoreRounds(data.score, data.total);
  const content = h(
    'div',
    { display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', flexGrow: 1 },
    scoreBlock(data, brand, 236, 120),
    line(data, brand, 58, 620, 20),
    h(
      'div',
      { display: 'flex', gap: 14, marginTop: 34, marginBottom: 22 },
      ...rounds.map((k) => stickerImg(k, 64, brand)),
    ),
  );
  return flyer(
    size,
    brand,
    { tone: 'green', art: { svg: art, size: 860, top: 230, right: 300 }, host: data.host },
    content,
  );
};

export const dailyScore: Template<DailyScoreData> = (data, size, brand) =>
  (size.height > size.width ? story : linkCard)(data, size, brand);
