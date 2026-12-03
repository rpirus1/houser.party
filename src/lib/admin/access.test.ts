import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetAccessKeyCache, verifyAccessJwt, type AccessConfig } from './access';
import { b64url, certsResponse, makeKey, sign, type TestKey } from './test-support';

const TEAM = 'houser.cloudflareaccess.com';
const AUD = 'aud-tag-123';
const CONFIG: AccessConfig = {
  teamDomain: TEAM,
  aud: AUD,
  adminEmails: 'Ruslan@Example.com, other@example.com',
};
const NOW = 1_800_000_000;

const goodClaims = (over: Record<string, unknown> = {}) => ({
  iss: `https://${TEAM}`,
  aud: [AUD],
  email: 'ruslan@example.com',
  exp: NOW + 3600,
  nbf: NOW - 10,
  ...over,
});

let key: TestKey;
let fetchMock: ReturnType<typeof vi.fn>;
const deps = () => ({ fetch: fetchMock as unknown as typeof fetch, now: () => NOW });

beforeEach(async () => {
  resetAccessKeyCache();
  key = await makeKey('k1');
  fetchMock = vi.fn(async () => certsResponse(key));
});

describe('verifyAccessJwt', () => {
  it('accepts a valid token and returns the email', async () => {
    const token = await sign(key, goodClaims());
    expect(await verifyAccessJwt(token, CONFIG, deps())).toEqual({ email: 'ruslan@example.com' });
    expect(fetchMock).toHaveBeenCalledWith(
      `https://${TEAM}/cdn-cgi/access/certs`,
      expect.anything(),
    );
  });

  it('accepts aud as a plain string and the email in any letter case', async () => {
    const token = await sign(key, goodClaims({ aud: AUD, email: 'RUSLAN@example.com' }));
    expect(await verifyAccessJwt(token, CONFIG, deps())).not.toBeNull();
  });

  it('caches the keys: a second token costs no second fetch', async () => {
    const token = await sign(key, goodClaims());
    await verifyAccessJwt(token, CONFIG, deps());
    await verifyAccessJwt(token, CONFIG, deps());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([null, undefined, '', 'abc', 'a.b', 'a.b.c', 'a.b.c.d'])('rejects %j', async (t) => {
    expect(await verifyAccessJwt(t, CONFIG, deps())).toBeNull();
  });

  it('rejects a bad signature', async () => {
    const token = await sign(key, goodClaims());
    const [h, p, s] = token.split('.') as [string, string, string];
    const tampered = `${h}.${b64url(JSON.stringify(goodClaims({ email: 'other@example.com' })))}.${s}`;
    expect(await verifyAccessJwt(tampered, CONFIG, deps())).toBeNull();
    const flipped = `${h}.${p}.${s.slice(0, -4)}${s.endsWith('AAAA') ? 'BBBB' : 'AAAA'}`;
    expect(await verifyAccessJwt(flipped, CONFIG, deps())).toBeNull();
  });

  it('rejects a token signed by a key that is not in the team set', async () => {
    const stranger = await makeKey('k1'); // same kid, different key
    const token = await sign(stranger, goodClaims());
    expect(await verifyAccessJwt(token, CONFIG, deps())).toBeNull();
  });

  it('rejects an unknown kid', async () => {
    const other = await makeKey('nope');
    expect(await verifyAccessJwt(await sign(other, goodClaims()), CONFIG, deps())).toBeNull();
  });

  it('rejects other algorithms, including none', async () => {
    expect(
      await verifyAccessJwt(await sign(key, goodClaims(), { alg: 'HS256' }), CONFIG, deps()),
    ).toBeNull();
    const none = `${b64url(JSON.stringify({ alg: 'none', kid: 'k1' }))}.${b64url(JSON.stringify(goodClaims()))}.`;
    expect(await verifyAccessJwt(none, CONFIG, deps())).toBeNull();
  });

  it('rejects the wrong aud', async () => {
    expect(
      await verifyAccessJwt(await sign(key, goodClaims({ aud: ['other'] })), CONFIG, deps()),
    ).toBeNull();
    expect(
      await verifyAccessJwt(await sign(key, goodClaims({ aud: undefined })), CONFIG, deps()),
    ).toBeNull();
  });

  it('rejects the wrong iss', async () => {
    expect(
      await verifyAccessJwt(
        await sign(key, goodClaims({ iss: 'https://evil.cloudflareaccess.com' })),
        CONFIG,
        deps(),
      ),
    ).toBeNull();
  });

  it('rejects an expired token, and one without exp', async () => {
    expect(
      await verifyAccessJwt(await sign(key, goodClaims({ exp: NOW - 120 })), CONFIG, deps()),
    ).toBeNull();
    expect(
      await verifyAccessJwt(await sign(key, goodClaims({ exp: undefined })), CONFIG, deps()),
    ).toBeNull();
  });

  it('rejects a token that is not valid yet', async () => {
    expect(
      await verifyAccessJwt(await sign(key, goodClaims({ nbf: NOW + 600 })), CONFIG, deps()),
    ).toBeNull();
  });

  it('rejects an email that is not on the list, or missing', async () => {
    expect(
      await verifyAccessJwt(
        await sign(key, goodClaims({ email: 'stranger@example.com' })),
        CONFIG,
        deps(),
      ),
    ).toBeNull();
    expect(
      await verifyAccessJwt(await sign(key, goodClaims({ email: undefined })), CONFIG, deps()),
    ).toBeNull();
  });

  it('denies everything while the settings are placeholders or empty', async () => {
    const token = await sign(key, goodClaims());
    for (const bad of [
      { ...CONFIG, teamDomain: 'REPLACE_WITH_TEAM.cloudflareaccess.com' },
      { ...CONFIG, teamDomain: '' },
      { ...CONFIG, teamDomain: 'evil.example.com' },
      { ...CONFIG, aud: 'REPLACE_WITH_APPLICATION_AUD_TAG' },
      { ...CONFIG, aud: '' },
      { ...CONFIG, adminEmails: 'REPLACE_WITH_ADMIN_EMAIL' },
      { ...CONFIG, adminEmails: '' },
    ]) {
      expect(await verifyAccessJwt(token, bad, deps())).toBeNull();
    }
  });

  it('fails closed when the keys cannot be fetched', async () => {
    fetchMock.mockResolvedValue(new Response('nope', { status: 500 }));
    expect(await verifyAccessJwt(await sign(key, goodClaims()), CONFIG, deps())).toBeNull();
    fetchMock.mockRejectedValue(new Error('network'));
    resetAccessKeyCache();
    expect(await verifyAccessJwt(await sign(key, goodClaims()), CONFIG, deps())).toBeNull();
  });

  it('refetches the keys for an unknown kid, but at most once a minute', async () => {
    let t = NOW;
    const clock = { fetch: fetchMock as unknown as typeof fetch, now: () => t };
    await verifyAccessJwt(await sign(key, goodClaims()), CONFIG, clock); // loads k1
    const rotated = await makeKey('k2');
    fetchMock.mockImplementation(async () => certsResponse(key, rotated));
    const token = await sign(rotated, goodClaims());
    expect(await verifyAccessJwt(token, CONFIG, clock)).toBeNull(); // too soon to look again
    expect(fetchMock).toHaveBeenCalledTimes(1);
    t += 61;
    expect(await verifyAccessJwt(token, CONFIG, clock)).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
