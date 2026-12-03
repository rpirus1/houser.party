import { describe, expect, it, vi } from 'vitest';
import type { ShareMethod } from '../core/analytics-event';
import { shareMessage } from '../core/share';
import { loadStoryFile, shareResult, shareStory, type ShareDeps } from './share';

const message = shareMessage({
  day: 3,
  rounds: [
    { correct: true, hintUsed: false },
    { correct: true, hintUsed: true },
    { correct: false, hintUsed: false },
    { correct: true, hintUsed: false },
    { correct: true, hintUsed: false },
  ],
  siteUrl: 'https://houser.test',
});

const abort = () => new DOMException('dismissed', 'AbortError');
const denied = () => new DOMException('no', 'NotAllowedError');

function deps(over: Partial<ShareDeps> = {}) {
  const taps: [ShareMethod, number][] = [];
  const d: ShareDeps = {
    download: vi.fn(),
    tap: (m, s) => taps.push([m, s]),
    ...over,
  };
  return { d, taps };
}

describe('shareResult', () => {
  it('uses navigator.share with text and url, and reports web_share', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn();
    const { d, taps } = deps({ share, writeText });
    expect(await shareResult(message, d)).toEqual({ status: 'shared', method: 'web_share' });
    expect(share).toHaveBeenCalledWith({
      text: 'My ears went out dancing. 4/5 on Houser Daily #3',
      url: 'https://houser.test/daily/share/4',
    });
    expect(writeText).not.toHaveBeenCalled();
    expect(taps).toEqual([['web_share', 4]]);
  });

  it('attaches the card image, with the text and link in the message, when files can be shared', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const canShare = vi.fn().mockReturnValue(true);
    const { d, taps } = deps({ share, canShare });
    const file = new File(['png'], 'houser-daily-4.png', { type: 'image/png' });
    expect(await shareResult(message, d, file)).toEqual({ status: 'shared', method: 'web_share' });
    expect(share).toHaveBeenCalledWith({ files: [file], text: message.full });
    expect(taps).toEqual([['web_share', 4]]);
  });

  it('shares text and link without the image when files cannot be shared', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const { d } = deps({ share, canShare: () => false });
    const file = new File(['png'], 'x.png', { type: 'image/png' });
    await shareResult(message, d, file);
    expect(share).toHaveBeenCalledWith({ text: message.text, url: message.url });
  });

  it('does not fall back to a second sheet when the image share is dismissed', async () => {
    const share = vi.fn().mockRejectedValue(abort());
    const { d, taps } = deps({ share, canShare: () => true });
    const file = new File(['png'], 'x.png', { type: 'image/png' });
    expect(await shareResult(message, d, file)).toEqual({
      status: 'cancelled',
      method: 'web_share',
    });
    expect(share).toHaveBeenCalledTimes(1);
    expect(taps).toEqual([]);
  });

  it('copies the two-line text when there is no share sheet', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const { d, taps } = deps({ writeText });
    expect(await shareResult(message, d)).toEqual({ status: 'copied', method: 'clipboard' });
    expect(writeText).toHaveBeenCalledWith(
      'My ears went out dancing. 4/5 on Houser Daily #3\nhttps://houser.test/daily/share/4',
    );
    expect(taps).toEqual([['clipboard', 4]]);
  });

  it('treats a dismissed share sheet as cancelled: no copy, no event', async () => {
    const writeText = vi.fn();
    const { d, taps } = deps({ share: vi.fn().mockRejectedValue(abort()), writeText });
    expect(await shareResult(message, d)).toEqual({ status: 'cancelled', method: 'web_share' });
    expect(writeText).not.toHaveBeenCalled();
    expect(taps).toEqual([]);
  });

  it('falls back to the clipboard when sharing fails for another reason', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const { d } = deps({ share: vi.fn().mockRejectedValue(denied()), writeText });
    expect(await shareResult(message, d)).toEqual({ status: 'copied', method: 'clipboard' });
  });

  it('reports failure when nothing works, and sends no event', async () => {
    const none = deps();
    expect((await shareResult(message, none.d)).status).toBe('failed');
    const blocked = deps({ writeText: vi.fn().mockRejectedValue(denied()) });
    expect((await shareResult(message, blocked.d)).status).toBe('failed');
    expect(none.taps).toEqual([]);
    expect(blocked.taps).toEqual([]);
  });
});

describe('shareStory', () => {
  const file = new File([new Uint8Array([1, 2, 3])], 'houser-daily-4.png', { type: 'image/png' });

  it('shares the file when canShare allows it', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const { d, taps } = deps({ share, canShare: () => true });
    expect(await shareStory(file, 4, d)).toEqual({ status: 'shared', method: 'story' });
    expect(share).toHaveBeenCalledWith({ files: [file] });
    expect(d.download).not.toHaveBeenCalled();
    expect(taps).toEqual([['story', 4]]);
  });

  it('downloads when files cannot be shared', async () => {
    const share = vi.fn();
    const { d, taps } = deps({ share, canShare: () => false });
    expect(await shareStory(file, 4, d)).toEqual({ status: 'saved', method: 'story' });
    expect(share).not.toHaveBeenCalled();
    expect(d.download).toHaveBeenCalledWith(file);
    expect(taps).toEqual([['story', 4]]);
  });

  it('downloads when there is no Web Share at all', async () => {
    const { d } = deps();
    expect((await shareStory(file, 2, d)).status).toBe('saved');
  });

  it('does not download behind the back of a player who dismissed the sheet', async () => {
    const { d, taps } = deps({
      share: vi.fn().mockRejectedValue(abort()),
      canShare: () => true,
    });
    expect(await shareStory(file, 4, d)).toEqual({ status: 'cancelled', method: 'story' });
    expect(d.download).not.toHaveBeenCalled();
    expect(taps).toEqual([]);
  });

  it('reports failure when the download throws', async () => {
    const { d, taps } = deps({
      download: () => {
        throw new Error('blocked');
      },
    });
    expect((await shareStory(file, 4, d)).status).toBe('failed');
    expect(taps).toEqual([]);
  });
});

describe('loadStoryFile', () => {
  const png = (type = 'image/png') =>
    new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'content-type': type } });

  it('returns a PNG File', async () => {
    const f = await loadStoryFile('/og/x.png', 'x.png', async () => png());
    expect(f?.name).toBe('x.png');
    expect(f?.type).toBe('image/png');
    expect(f?.size).toBe(4);
  });

  it('returns null for a 404, an HTML fallback page or a network error', async () => {
    expect(await loadStoryFile('/a', 'a.png', async () => new Response('', { status: 404 }))).toBe(
      null,
    );
    expect(await loadStoryFile('/a', 'a.png', async () => png('text/html'))).toBe(null);
    expect(
      await loadStoryFile('/a', 'a.png', async () => {
        throw new TypeError('offline');
      }),
    ).toBe(null);
  });
});
