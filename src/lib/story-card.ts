/**
 * The shared story image with the player's own rounds (D56). The cards are built once per score
 * (scripts/og/daily-score.ts) and leave a strip empty; the result screen draws one sticker per
 * round into it, in order, on a canvas, so the image shows exactly what the page shows. Nothing
 * leaves the device: the composed PNG only goes where the player shares or saves it.
 *
 * `STORY_STICKERS` is the one place both sides read the strip's position from.
 */
import { stickerSvg, type StickerInks, type StickerKind } from '../components/stickers';

export const STORY_SIZE = { width: 1080, height: 1920 } as const;

/** The sticker strip on the 1080×1920 story: left edge, top, sticker side and gap, in px. */
export const STORY_STICKERS = { left: 96, top: 1372, size: 140, gap: 26 } as const;

/** Where sticker `i` goes on the story. */
export function stickerSlot(i: number): { x: number; y: number; size: number } {
  const { left, top, size, gap } = STORY_STICKERS;
  return { x: left + i * (size + gap), y: top, size };
}

/** The story background for a score: everything but the stickers. */
export const storyBasePath = (score: number): string => `/og/daily-score-${score}-story.png`;

export const svgDataUri = (svg: string): string =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** The page's colours as hex, for SVG drawn onto a canvas (where CSS variables do not apply). */
export function pageInks(root: Element = document.documentElement): StickerInks {
  const css = getComputedStyle(root);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    ink: v('--color-ink', '#14110f'),
    fill: v('--color-pink', '#ff6fa8'),
    paper: v('--color-paper', '#efe4d2'),
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not load ${src.slice(0, 40)}`));
    img.src = src;
  });
}

/**
 * The story PNG for this game: the score's background with a sticker per round drawn in.
 * Returns null when anything fails (no canvas, the background missing), so the caller can fall
 * back to the plain background.
 */
export async function composeStory(
  score: number,
  kinds: readonly StickerKind[],
  name: string,
  inks: StickerInks = pageInks(),
): Promise<File | null> {
  try {
    const res = await fetch(storyBasePath(score));
    if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('image/')) return null;
    const baseUrl = URL.createObjectURL(await res.blob());
    try {
      const base = await loadImage(baseUrl);
      const canvas = document.createElement('canvas');
      canvas.width = STORY_SIZE.width;
      canvas.height = STORY_SIZE.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(base, 0, 0, STORY_SIZE.width, STORY_SIZE.height);
      const stickers = await Promise.all(
        kinds.map((k) => loadImage(svgDataUri(stickerSvg(k, inks)))),
      );
      stickers.forEach((img, i) => {
        const { x, y, size } = stickerSlot(i);
        ctx.drawImage(img, x, y, size, size);
      });
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
      return blob ? new File([blob], name, { type: 'image/png' }) : null;
    } finally {
      URL.revokeObjectURL(baseUrl);
    }
  } catch {
    return null;
  }
}
