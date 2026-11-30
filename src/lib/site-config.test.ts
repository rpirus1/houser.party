import { afterEach, describe, expect, it, vi } from 'vitest';
import { SITE_URL, siteHost, siteUrl } from './site-config';

afterEach(() => vi.unstubAllEnvs());

describe('site URL', () => {
  it('defaults to the workers.dev origin until the custom domain (W2-12)', () => {
    vi.stubEnv('HOUSER_SITE_URL', '');
    expect(SITE_URL).toBe('https://houser.ruslan-pirus.workers.dev');
    expect(siteUrl()).toBe(SITE_URL);
    expect(siteHost()).toBe('houser.ruslan-pirus.workers.dev');
  });

  it('HOUSER_SITE_URL overrides it, without a trailing slash', () => {
    vi.stubEnv('HOUSER_SITE_URL', ' https://houser.party/ ');
    expect(siteUrl()).toBe('https://houser.party');
    expect(siteHost()).toBe('houser.party');
  });
});
