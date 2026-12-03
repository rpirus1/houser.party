import { afterEach, describe, expect, it, vi } from 'vitest';
import { SITE_URL, indexingAllowed, isProductionSite, siteHost, siteUrl } from './site-config';

afterEach(() => vi.unstubAllEnvs());

describe('site URL', () => {
  it('defaults to the custom domain (W2-12)', () => {
    vi.stubEnv('HOUSER_SITE_URL', '');
    expect(SITE_URL).toBe('https://houser.party');
    expect(siteUrl()).toBe(SITE_URL);
    expect(siteHost()).toBe('houser.party');
  });

  it('HOUSER_SITE_URL overrides it, without a trailing slash', () => {
    vi.stubEnv('HOUSER_SITE_URL', ' https://houser.ruslan-pirus.workers.dev/ ');
    expect(siteUrl()).toBe('https://houser.ruslan-pirus.workers.dev');
    expect(siteHost()).toBe('houser.ruslan-pirus.workers.dev');
  });
});

describe('indexing switch (W2-11)', () => {
  it('is on by default: the site URL is the custom domain', () => {
    vi.stubEnv('HOUSER_SITE_URL', '');
    vi.stubEnv('HOUSER_SEO_AUDIT', '');
    expect(isProductionSite()).toBe(true);
    expect(indexingAllowed()).toBe(true);
  });

  it('is off on the workers.dev origin', () => {
    vi.stubEnv('HOUSER_SITE_URL', 'https://houser.ruslan-pirus.workers.dev');
    vi.stubEnv('HOUSER_SEO_AUDIT', '');
    expect(isProductionSite()).toBe(false);
    expect(indexingAllowed()).toBe(false);
  });

  it('is on for the custom domain, whatever its case or trailing slash', () => {
    vi.stubEnv('HOUSER_SITE_URL', 'https://Houser.party/');
    vi.stubEnv('HOUSER_SEO_AUDIT', '');
    expect(isProductionSite()).toBe(true);
    expect(indexingAllowed()).toBe(true);
  });

  it('a lookalike host does not count', () => {
    vi.stubEnv('HOUSER_SITE_URL', 'https://houser.party.evil.example');
    vi.stubEnv('HOUSER_SEO_AUDIT', '');
    expect(indexingAllowed()).toBe(false);
  });

  it('HOUSER_SEO_AUDIT=1 treats the build as publishable (Lighthouse only)', () => {
    vi.stubEnv('HOUSER_SITE_URL', 'http://localhost:4321');
    vi.stubEnv('HOUSER_SEO_AUDIT', '1');
    expect(isProductionSite()).toBe(false);
    expect(indexingAllowed()).toBe(true);
  });
});
