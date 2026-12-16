import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, inlineHandlers, inlineScriptHashes } from './csp';

const sha = (s: string) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;

describe('inlineScriptHashes', () => {
  it('hashes inline scripts that run, once each, and skips files and data blocks', () => {
    const a = "navigator.serviceWorker.register('/sw.js')";
    const b = 'import("/x.js")';
    const html = `<script>${a}</script><script type="module">${b}</script><script>${a}</script>
      <script src="/_astro/a.js"></script><script type="module" src="/b.js"></script>
      <script type="application/ld+json">{"@type":"Thing"}</script>`;
    expect(inlineScriptHashes(html)).toEqual([sha(a), sha(b)]);
  });
});

describe('inlineHandlers', () => {
  it('finds onclick-style attributes but not words that start with "on" in text', () => {
    expect(
      inlineHandlers('<button onclick="go()">Go</button><img src=x onerror=alert(1)>'),
    ).toEqual(['onclick', 'onerror']);
    expect(inlineHandlers('<p class="one">Turn on = off</p><a href="/online">online</a>')).toEqual(
      [],
    );
  });
});

describe('contentSecurityPolicy', () => {
  it('allows our own scripts plus the hashes, the preview CDNs for audio, and no framing', () => {
    const csp = contentSecurityPolicy(["'sha256-b'", "'sha256-a'", "'sha256-a'"]);
    expect(csp).toContain("script-src 'self' 'sha256-a' 'sha256-b';");
    expect(csp).toContain("media-src 'self' https://*.dzcdn.net");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
  });
});
