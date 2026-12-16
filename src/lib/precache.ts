/**
 * What the service worker precaches (W2-09, D31; trimmed in PERF-01). Workbox globs every
 * built file, so hashed `_astro/*` assets that only the admin panel or the dev pages use (their
 * islands, the moodboard's fonts) used to be downloaded by every visitor. This keeps an `_astro/`
 * file only when a precached page reaches it: from the HTML, through script imports, or through
 * a stylesheet's `url()`. Everything outside `_astro/` (pages, icons, images) is left as is.
 * Build-time only.
 */

/** `_astro/<file>` paths referenced in a built HTML, JS or CSS file. */
export function assetRefs(text: string): string[] {
  const out = new Set<string>();
  // Absolute (`/_astro/x.js`), root-relative in Vite's dep maps (`_astro/x.js`) and CSS `url()`.
  for (const m of text.matchAll(
    /(?:^|[^A-Za-z0-9_.-])\/?_astro\/([A-Za-z0-9_.@~-]+\.[a-z0-9]+)/g,
  )) {
    out.add(`_astro/${m[1]}`);
  }
  // Sibling imports inside a chunk: `import("./x.js")`, `from "./x.js"`.
  for (const m of text.matchAll(/["'`]\.\/([A-Za-z0-9_.@~-]+\.(?:js|css|woff2?))["'`]/g)) {
    out.add(`_astro/${m[1]}`);
  }
  return [...out];
}

/**
 * Every `_astro/` file reachable from `roots` (paths relative to the build directory).
 * `read` returns a file's text, or null when it does not exist or is binary.
 */
export function reachableAssets(
  roots: string[],
  read: (path: string) => string | null,
): Set<string> {
  const seen = new Set<string>();
  const queue = [...roots];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    const text = /\.(html|js|css|mjs)$/.test(file) ? read(file) : null;
    if (text === null) continue;
    for (const ref of assetRefs(text)) {
      if (seen.has(ref)) continue;
      seen.add(ref);
      queue.push(ref);
    }
  }
  return seen;
}

/** Drop the `_astro/` entries no precached page reaches; keep every other entry. */
export function keepReachable<T extends { url: string }>(
  entries: T[],
  read: (path: string) => string | null,
): { kept: T[]; dropped: string[] } {
  const roots = entries.filter((e) => e.url.endsWith('.html')).map((e) => e.url);
  const reachable = reachableAssets(roots, read);
  const kept: T[] = [];
  const dropped: string[] = [];
  for (const e of entries) {
    if (!e.url.startsWith('_astro/') || reachable.has(e.url)) kept.push(e);
    else dropped.push(e.url);
  }
  return { kept, dropped };
}
