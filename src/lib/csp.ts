import { createHash } from 'node:crypto';

/**
 * The site's Content-Security-Policy (SEC-01). Build-time only: `astro.config.mjs` hashes every
 * inline script in the built HTML and writes the policy into `_headers`, so it reaches browsers as
 * a real response header (a `<meta>` policy cannot set `frame-ancestors`).
 *
 * Scripts: our own files plus the hashed inline scripts Astro emits (island loaders, the service
 * worker registration). Styles allow inline: islands and the DNA stars set `style` attributes.
 * Audio: the Deezer and Apple preview CDNs, the only third-party requests the site makes.
 */

/** In `public/_headers`; the build replaces it with the policy and fails if it is missing. */
export const CSP_PLACEHOLDER = '__CONTENT_SECURITY_POLICY__';

const MEDIA_HOSTS = [
  'https://*.dzcdn.net',
  'https://*.itunes.apple.com',
  'https://*.mzstatic.com',
  'https://*.apple.com',
];

const SCRIPT_RE = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
/** A data block (`application/ld+json`, …) is not run, so CSP does not apply to it. */
const isExecutable = (attrs: string) => {
  if (/\bsrc\s*=/i.test(attrs)) return false;
  const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase();
  return (
    !type || type === 'module' || type === 'text/javascript' || type === 'application/javascript'
  );
};

/** `'sha256-…'` sources of the inline scripts the page runs, in document order, de-duplicated. */
export function inlineScriptHashes(html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(SCRIPT_RE)) {
    if (!isExecutable(m[1] ?? '')) continue;
    out.add(
      `'sha256-${createHash('sha256')
        .update(m[2] ?? '', 'utf8')
        .digest('base64')}'`,
    );
  }
  return [...out];
}

/** Inline event-handler attributes (`onclick="…"`), which a hash-based policy blocks. */
export function inlineHandlers(html: string): string[] {
  const out: string[] = [];
  for (const tag of html.match(/<[a-z][^>]*>/gi) ?? []) {
    for (const m of tag.matchAll(/\s(on[a-z]+)\s*=/gi)) out.push(m[1] as string);
  }
  return out;
}

/** The policy for a set of inline script hashes (sorted, so the header is stable between builds). */
export function contentSecurityPolicy(scriptHashes: Iterable<string>): string {
  const hashes = [...new Set(scriptHashes)].sort();
  return [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `media-src 'self' ${MEDIA_HOSTS.join(' ')}`,
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // No upgrade-insecure-requests: every URL is relative or https already, HSTS covers the rest,
    // and on http://localhost it turns the service worker's fetch into https, which fails.
  ].join('; ');
}
