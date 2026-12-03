/**
 * Share actions for the result screen (W2-06). Everything the browser provides comes in through
 * `ShareDeps`, so the decision logic is unit-tested without a DOM.
 *
 *   Share        navigator.share({ files: [card], text }) or ({ text, url })  →  else the clipboard
 *   Save image   share the 9:16 PNG as a file  →  else a download
 *
 * Each success fires `share_tap` with the method and the score. A player who dismisses the share
 * sheet is not an error and not a tap: nothing is sent and nothing is copied behind their back.
 */
import type { ShareMethod } from '../core/analytics-event';
import type { ShareMessage } from '../core/share';
import { track } from './analytics';

export type ShareStatus = 'shared' | 'copied' | 'saved' | 'cancelled' | 'failed';

export interface ShareOutcome {
  status: ShareStatus;
  method: ShareMethod;
}

export interface ShareDeps {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
  writeText?: (text: string) => Promise<void>;
  /** Start a file download. */
  download: (file: File) => void;
  tap: (method: ShareMethod, score: number) => void;
}

const isAbort = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError';

/**
 * Share the result: with the card image attached when the browser can share files (the text and
 * link then travel in the message, as some apps drop `url` next to a file), else the text and
 * link; fall back to the clipboard when there is no share sheet.
 */
export async function shareResult(
  message: ShareMessage,
  deps: ShareDeps,
  image?: File | null,
): Promise<ShareOutcome> {
  if (deps.share) {
    const withImage: ShareData | null = image ? { files: [image], text: message.full } : null;
    const data =
      withImage && deps.canShare?.(withImage)
        ? withImage
        : { text: message.text, url: message.url };
    try {
      await deps.share(data);
      deps.tap('web_share', message.score);
      return { status: 'shared', method: 'web_share' };
    } catch (e) {
      if (isAbort(e)) return { status: 'cancelled', method: 'web_share' };
      // Any other failure (blocked, not allowed, no handler): try the clipboard instead.
    }
  }
  if (deps.writeText) {
    try {
      await deps.writeText(message.full);
      deps.tap('clipboard', message.score);
      return { status: 'copied', method: 'clipboard' };
    } catch {
      // Permission denied or no secure context.
    }
  }
  return { status: 'failed', method: 'clipboard' };
}

/** Share the story PNG as a file when the browser can, otherwise download it. */
export async function shareStory(
  file: File,
  score: number,
  deps: ShareDeps,
): Promise<ShareOutcome> {
  const data: ShareData = { files: [file] };
  if (deps.share && deps.canShare?.(data)) {
    try {
      await deps.share(data);
      deps.tap('story', score);
      return { status: 'shared', method: 'story' };
    } catch (e) {
      if (isAbort(e)) return { status: 'cancelled', method: 'story' };
    }
  }
  try {
    deps.download(file);
    deps.tap('story', score);
    return { status: 'saved', method: 'story' };
  } catch {
    return { status: 'failed', method: 'story' };
  }
}

/**
 * Fetch the story image ahead of the tap. Safari only allows `navigator.share` right after a user
 * gesture, so the click must not wait for a download first.
 */
export async function loadStoryFile(
  url: string,
  name: string,
  fetchImpl: typeof fetch = fetch,
): Promise<File | null> {
  try {
    const res = await fetchImpl(url);
    if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('image/')) return null;
    return new File([await res.blob()], name, { type: 'image/png' });
  } catch {
    return null;
  }
}

/** The real browser: Web Share, Clipboard, an anchor download, and the analytics beacon. */
export function browserDeps(): ShareDeps {
  const nav = navigator;
  return {
    ...(typeof nav.share === 'function' ? { share: (d: ShareData) => nav.share(d) } : {}),
    ...(typeof nav.canShare === 'function' ? { canShare: (d: ShareData) => nav.canShare(d) } : {}),
    ...(nav.clipboard?.writeText ? { writeText: (t: string) => nav.clipboard.writeText(t) } : {}),
    download: (file) => {
      const href = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = href;
      a.download = file.name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 10_000);
    },
    tap: (method, score) => track('share_tap', { method, score }),
  };
}
