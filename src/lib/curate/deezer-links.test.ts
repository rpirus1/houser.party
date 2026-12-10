import { describe, expect, it, vi } from 'vitest';
import { LINK_ERROR, isDeezerHost, parseSourceInput, resolveShortLink } from './deezer-links';

describe('parseSourceInput', () => {
  it.each([
    ['https://www.deezer.com/us/album/660780761', 'album', 660780761],
    ['https://www.deezer.com/en/album/660780761', 'album', 660780761],
    [
      'https://www.deezer.com/nl/album/660780761?utm_source=deezer&utm_content=album-660780761',
      'album',
      660780761,
    ],
    ['https://www.deezer.com/album/660780761', 'album', 660780761],
    ['https://www.deezer.com/en/playlist/1234567?utm=x', 'playlist', 1234567],
    ['https://deezer.com/playlist/42424', 'playlist', 42424],
    ['https://www.deezer.com/pt-br/playlist/42424/', 'playlist', 42424],
    ['https://m.deezer.com/fr/album/1234', 'album', 1234],
    ['www.deezer.com/en/album/660780761', 'album', 660780761],
    ['  https://www.deezer.com/en/album/660780761  ', 'album', 660780761],
    // the redirect form of a share link already carries its destination
    [
      'https://link.deezer.com/?awf=x&dest=https%3A%2F%2Fwww.deezer.com%2Falbum%2F660780761%3Futm_source%3Ddeezer',
      'album',
      660780761,
    ],
  ])('%s', (input, kind, id) => {
    expect(parseSourceInput(input)).toEqual({ ok: true, kind, id });
  });

  it('reads bare ids and leaves the kind to the caller', () => {
    expect(parseSourceInput(' 9876543 ')).toEqual({ ok: true, kind: null, id: 9876543 });
    expect(parseSourceInput('dz:555')).toEqual({ ok: true, kind: null, id: 555 });
  });

  it('marks share links to be opened', () => {
    for (const u of [
      'https://link.deezer.com/s/35cj6C0AXNsZNXG24550e',
      'https://deezer.page.link/abc123',
      'link.deezer.com/s/x',
    ]) {
      const r = parseSourceInput(u);
      expect(r, u).toMatchObject({ ok: true, short: expect.any(URL) });
    }
  });

  it('refuses everything else with one message', () => {
    for (const bad of [
      'https://open.spotify.com/playlist/abc',
      'spotify:playlist:abc',
      'https://example.com/playlist/12345',
      'https://evil.example/?dest=https%3A%2F%2Fwww.deezer.com%2Falbum%2F1',
      'https://www.deezer.com.evil.example/album/123',
      'https://www.deezer.com/en/artist/123',
      'https://link.deezer.com/?dest=https%3A%2F%2Fexample.com%2Falbum%2F1',
      'my list',
      '12',
      '',
      'javascript:alert(1)',
    ]) {
      const r = parseSourceInput(bad);
      expect(r.ok, bad).toBe(false);
      if (!r.ok && !/spotify/i.test(bad)) expect(r.message, bad).toBe(LINK_ERROR);
    }
  });
});

describe('isDeezerHost', () => {
  it('allows deezer.com, its subdomains and deezer.page.link only', () => {
    expect(
      ['deezer.com', 'www.deezer.com', 'link.deezer.com', 'deezer.page.link'].every(isDeezerHost),
    ).toBe(true);
    expect(
      ['deezer.com.evil.example', 'notdeezer.com', 'evildeezer.com', 'page.link'].some(
        isDeezerHost,
      ),
    ).toBe(false);
  });
});

describe('resolveShortLink', () => {
  const redirect = (to: string, status = 301) =>
    new Response(null, { status, headers: { Location: to } });
  const mockFetch = (...answers: Response[]) => {
    const f = vi.fn(async () => answers.shift() ?? new Response('no', { status: 500 }));
    return f as unknown as typeof fetch & ReturnType<typeof vi.fn>;
  };
  const start = (u: string) => new URL(u);

  it('follows the app share link: one request, the dest parameter is read, not fetched', async () => {
    const f = mockFetch(
      redirect(
        'https://link.deezer.com/?awf=abc&dest=https%3A%2F%2Fwww.deezer.com%2Falbum%2F660780761%3Futm_source%3Ddeezer',
      ),
    );
    const r = await resolveShortLink(f, start('https://link.deezer.com/s/35cj6C0AXNsZNXG24550e'));
    expect(r).toEqual({ ok: true, kind: 'album', id: 660780761 });
    expect(f).toHaveBeenCalledTimes(1);
    expect(f).toHaveBeenCalledWith(
      'https://link.deezer.com/s/35cj6C0AXNsZNXG24550e',
      expect.objectContaining({ redirect: 'manual' }),
    );
  });

  it('follows a chain of Deezer redirects to a page URL (also with a relative Location)', async () => {
    const f = mockFetch(
      redirect('https://link.deezer.com/s/second'),
      redirect('/?x=1', 302),
      redirect('https://www.deezer.com/nl/playlist/777?utm=1'),
    );
    expect(await resolveShortLink(f, start('https://deezer.page.link/abc'))).toEqual({
      ok: true,
      kind: 'playlist',
      id: 777,
    });
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('stops after 3 requests', async () => {
    const f = mockFetch(
      redirect('https://link.deezer.com/s/1'),
      redirect('https://link.deezer.com/s/2'),
      redirect('https://link.deezer.com/s/3'),
      redirect('https://www.deezer.com/album/1'),
    );
    const r = await resolveShortLink(f, start('https://link.deezer.com/s/0'));
    expect(r.ok).toBe(false);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('never requests a non-Deezer host, whether it is the start or a Location', async () => {
    const f = mockFetch(redirect('https://evil.example/album/1'));
    expect((await resolveShortLink(f, start('https://link.deezer.com/s/x'))).ok).toBe(false);
    expect(f).toHaveBeenCalledTimes(1);
    const g = mockFetch();
    expect((await resolveShortLink(g, start('https://evil.example/s/x'))).ok).toBe(false);
    expect(g).not.toHaveBeenCalled();
    const h = mockFetch(
      redirect('https://link.deezer.com/?dest=https%3A%2F%2Fevil.example%2Falbum%2F1'),
    );
    expect((await resolveShortLink(h, start('https://link.deezer.com/s/x'))).ok).toBe(false);
    expect(h).toHaveBeenCalledTimes(1);
  });

  it('fails with the link message on a non-redirect answer or a network error', async () => {
    expect(
      await resolveShortLink(
        mockFetch(new Response('hi', { status: 200 })),
        start('https://link.deezer.com/s/x'),
      ),
    ).toEqual({
      ok: false,
      message: LINK_ERROR,
    });
    const boom = (async () => {
      throw new Error('net');
    }) as unknown as typeof fetch;
    expect((await resolveShortLink(boom, start('https://link.deezer.com/s/x'))).ok).toBe(false);
  });
});
