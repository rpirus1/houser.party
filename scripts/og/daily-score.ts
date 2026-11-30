/**
 * Score card for the daily game: "4/5" and five pills, nothing about this player. Used by the 6
 * static share pages (`/daily/share/0…5`, D10, PLAN C11) at 1200×630 and as a 9:16 story.
 * The number is the signal; the pills only echo it (colour is never the only cue).
 */
import { h, type Template } from './card';

export interface DailyScoreData {
  score: number;
  total: number;
  /** Shown in the footer, e.g. `houser.ruslan-pirus.workers.dev`. */
  host: string;
}

/** Pixel metrics per layout. The story is centred and much taller; the landscape card is left-aligned. */
const LAYOUT = {
  landscape: {
    pad: 72,
    label: 24,
    score: 200,
    pillW: 72,
    pillH: 24,
    gap: 12,
    head: 40,
    sub: 24,
    host: 24,
  },
  story: {
    pad: 96,
    label: 36,
    score: 360,
    pillW: 120,
    pillH: 36,
    gap: 16,
    head: 56,
    sub: 32,
    host: 34,
  },
} as const;

export const dailyScore: Template<DailyScoreData> = (data, size, brand) => {
  const story = size.height > size.width;
  const m = story ? LAYOUT.story : LAYOUT.landscape;
  const align = story ? 'center' : 'flex-start';

  const pills = Array.from({ length: data.total }, (_, i) =>
    h('div', {
      width: m.pillW,
      height: m.pillH,
      borderRadius: m.pillH / 2,
      backgroundColor: i < data.score ? brand.accent : brand.surfaceOverlay,
      border: `2px solid ${i < data.score ? brand.accent : brand.border}`,
    }),
  );

  // The outer box has the exact size; the padded column sits inside it (yoga would add the padding to
  // a padded box's width and push the content out of the canvas).
  const column = h(
    'div',
    {
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      alignItems: align,
      flexGrow: 1,
      padding: m.pad,
    },
    h(
      'div',
      {
        display: 'flex',
        fontSize: m.label,
        fontWeight: 800,
        letterSpacing: 4,
        color: brand.accent,
      },
      'HOUSER DAILY',
    ),
    h(
      'div',
      { display: 'flex', flexDirection: 'column', alignItems: align },
      h(
        'div',
        { display: 'flex', fontSize: m.score, fontWeight: 800, lineHeight: 1, letterSpacing: -6 },
        `${data.score}/${data.total}`,
      ),
      h('div', { display: 'flex', gap: m.gap, marginTop: m.score * 0.12 }, ...pills),
      h(
        'div',
        { display: 'flex', fontSize: m.head, fontWeight: 700, marginTop: m.head * 0.9 },
        'Can you name the subgenre?',
      ),
      h(
        'div',
        { display: 'flex', fontSize: m.sub, color: brand.textMuted, marginTop: m.sub * 0.4 },
        'Five 30-second previews, a new set every day.',
      ),
    ),
    h(
      'div',
      { display: 'flex', fontSize: m.host, fontWeight: 700, color: brand.textMuted },
      data.host,
    ),
  );

  return h(
    'div',
    {
      display: 'flex',
      width: size.width,
      height: size.height,
      backgroundColor: brand.surface,
      color: brand.text,
      fontFamily: brand.fontFamily,
    },
    column,
  );
};
