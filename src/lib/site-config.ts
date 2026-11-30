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
 * TODO(W2-12): the custom domain houser.party goes live there. Until then a deploy that must
 * produce working previews on another origin sets `HOUSER_SITE_URL` at build time (Node only;
 * the client gets the value as a prop, never from the environment).
 */
export const SITE_URL = 'https://houser.party';

/** `SITE_URL`, or `HOUSER_SITE_URL` when the build sets it. Build-time (Node) use only. */
export function siteUrl(): string {
  const fromEnv = typeof process === 'undefined' ? undefined : process.env.HOUSER_SITE_URL;
  return (fromEnv?.trim() || SITE_URL).replace(/\/+$/, '');
}

/** Host part of `siteUrl()`, e.g. `houser.party`. */
export const siteHost = (): string => new URL(siteUrl()).host;
