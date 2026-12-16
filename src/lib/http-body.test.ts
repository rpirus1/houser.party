import { describe, expect, it } from 'vitest';
import { isSameOrigin, postOnly, readCapped, reply } from './http-body';

const post = (body: string, headers: Record<string, string> = {}) =>
  new Request('https://houser.party/api/flag', { method: 'POST', body, headers });

describe('readCapped', () => {
  it('reads a body up to the cap and refuses a longer one', async () => {
    expect(await readCapped(post('héllo'), 6)).toBe('héllo');
    expect(await readCapped(post('héllo!'), 6)).toBeNull();
    expect(await readCapped(new Request('https://houser.party/'), 6)).toBe('');
  });
});

describe('isSameOrigin', () => {
  it('trusts Origin, else Referer, and only for this host', () => {
    expect(isSameOrigin(post('', { origin: 'https://houser.party' }))).toBe(true);
    expect(isSameOrigin(post('', { referer: 'https://houser.party/daily/' }))).toBe(true);
    expect(isSameOrigin(post('', { origin: 'https://evil.example' }))).toBe(false);
    expect(isSameOrigin(post('', { origin: 'null' }))).toBe(false);
    expect(isSameOrigin(post(''))).toBe(false);
  });
});

describe('reply', () => {
  it('is never cached, sniffed or indexed', () => {
    const r = reply(400, 'bad');
    expect(r.status).toBe(400);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('x-robots-tag')).toBe('noindex');
    expect(postOnly().headers.get('allow')).toBe('POST');
    expect(postOnly().status).toBe(405);
  });
});
