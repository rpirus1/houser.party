/**
 * Site-wide switches that change what ships. Pure constants: no I/O.
 */

/**
 * Show `status: draft` content (subgenre pages, index cards, /learn list) in every build,
 * not just `astro dev`. Drafts render with a "Draft — not published" badge and `noindex`, and are
 * kept out of the DefinedTermSet JSON-LD.
 *
 * `true` for now: Ruslan is the only visitor of the workers.dev site and reviews drafts there.
 * TODO(W2-12): set to `false` when the custom domain launches, so only `reviewed` content ships.
 * See decision D23.
 */
export const SHOW_DRAFTS = true;

/**
 * The public origin: one value for canonical-ish absolute URLs (`og:image`), the share text and
 * the OG card footer. No trailing slash.
 *
 * The workers.dev URL for now, so link previews (`og:image`, the shared link) work on the only site
 * that exists. A build for another origin sets `HOUSER_SITE_URL` (Node only; the client gets the
 * value as a prop, never from the environment).
 * TODO(W2-12): set to `https://houser.party` when the custom domain launches, together with
 * `SHOW_DRAFTS` above. See decision D37.
 */
export const SITE_URL = 'https://houser.ruslan-pirus.workers.dev';

/** `SITE_URL`, or `HOUSER_SITE_URL` when the build sets it. Build-time (Node) use only. */
export function siteUrl(): string {
  const fromEnv = typeof process === 'undefined' ? undefined : process.env.HOUSER_SITE_URL;
  return (fromEnv?.trim() || SITE_URL).replace(/\/+$/, '');
}

/** Host part of `siteUrl()`, e.g. `houser.ruslan-pirus.workers.dev`. */
export const siteHost = (): string => new URL(siteUrl()).host;

/**
 * The custom domain's host (W2-11). One switch for crawlers: when `siteUrl()` is this host the
 * site may be indexed (`robots.txt` allows it and lists the sitemap); on any other origin
 * (workers.dev, localhost) `robots.txt` disallows everything. W2-12 flips it by setting `SITE_URL`
 * above; nothing else changes. See decision D40.
 */
export const PRODUCTION_HOST = 'houser.party';

/** True when the site is served from the custom domain. */
export function isProductionSite(url: string = siteUrl()): boolean {
  try {
    return new URL(url).host.toLowerCase() === PRODUCTION_HOST;
  } catch {
    return false;
  }
}

/**
 * May crawlers index this build? True on the custom domain, and for the Lighthouse build
 * (`HOUSER_SEO_AUDIT=1`, CI only), which is audited as if the content were published: it also
 * drops the page-level `noindex` of drafts, because Lighthouse's SEO category fails "page is
 * blocked from indexing". Build-time (Node) use only.
 */
export function indexingAllowed(): boolean {
  const audit = typeof process !== 'undefined' && process.env.HOUSER_SEO_AUDIT === '1';
  return audit || isProductionSite();
}

/** True for the Lighthouse build: page-level `noindex` is ignored so the SEO audits can run. */
export const seoAudit = (): boolean =>
  typeof process !== 'undefined' && process.env.HOUSER_SEO_AUDIT === '1';

/**
 * Ruslan's "buy me a coffee" page, linked from the home page's about section. A plain link, no
 * widget script (no third-party code or data flow). Empty = the button is not shown.
 * TODO(P-02): Ruslan provides the URL.
 */
export const COFFEE_URL: string = '';
