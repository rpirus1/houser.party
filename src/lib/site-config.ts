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
