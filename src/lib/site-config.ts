/**
 * Site-wide switches that change what ships. Pure constants: no I/O.
 */

/**
 * Show `status: draft` content (subgenre pages, index cards, /learn list) in every build,
 * not just `astro dev`. Drafts render with a "Draft — not published" badge and `noindex`, and are
 * kept out of the DefinedTermSet JSON-LD.
 *
 * `false` since the custom domain launched (W2-12, D58): only `reviewed` content ships. It was
 * `true` while Ruslan reviewed drafts on the workers.dev site (D23).
 */
export const SHOW_DRAFTS = false;

/**
 * The public origin: one value for canonical-ish absolute URLs (`og:image`), the share text and
 * the OG card footer. No trailing slash.
 *
 * The custom domain since W2-12 (D58; the workers.dev URL before, D37). A build for another origin
 * sets `HOUSER_SITE_URL` (Node only; the client gets the value as a prop, never from the
 * environment).
 */
export const SITE_URL = 'https://houser.party';

/** `SITE_URL`, or `HOUSER_SITE_URL` when the build sets it. Build-time (Node) use only. */
export function siteUrl(): string {
  const fromEnv = typeof process === 'undefined' ? undefined : process.env.HOUSER_SITE_URL;
  return (fromEnv?.trim() || SITE_URL).replace(/\/+$/, '');
}

/** Host part of `siteUrl()`, e.g. `houser.party`. */
export const siteHost = (): string => new URL(siteUrl()).host;

/**
 * The custom domain's host (W2-11). One switch for crawlers: when `siteUrl()` is this host the
 * site may be indexed (`robots.txt` allows it and lists the sitemap); on any other origin
 * (workers.dev, localhost) `robots.txt` disallows everything. W2-12 flipped it by setting `SITE_URL`
 * above. See decisions D40, D58.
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

/** Who runs Houser (D58): named on the privacy page and in the home page's JSON-LD. */
export const OWNER_NAME = 'Ruslan Pirus';

/**
 * The one public mailbox (footer, privacy page, JSON-LD). Cloudflare Email Routing forwards it to
 * Ruslan (W2-12).
 */
export const CONTACT_EMAIL = 'feedback@houser.party';

/** Houser's own social profiles, for the JSON-LD `sameAs` (D58). */
export const SOCIAL_PROFILES: readonly string[] = ['https://www.instagram.com/houser.party/'];

/**
 * Ruslan's "buy me a coffee" page, linked from the home page's about section. A plain link, no
 * widget script (no third-party code or data flow). Empty = the button is not shown.
 */
export const COFFEE_URL: string = 'https://buymeacoffee.com/ruslan.p';

/** Houser's Instagram account (footer). */
export const INSTAGRAM_URL = 'https://www.instagram.com/houser.party/';
