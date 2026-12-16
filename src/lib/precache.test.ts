import { describe, expect, it } from 'vitest';
import { assetRefs, keepReachable, reachableAssets } from './precache';

const files: Record<string, string> = {
  'index.html':
    '<link rel="stylesheet" href="/_astro/Base.a1.css"><astro-island component-url="/_astro/Player.b2.js" renderer-url="/_astro/client.c3.js"></astro-island>',
  '_astro/Base.a1.css': '@font-face{src:url(/_astro/inter-latin-wght.d4.woff2)}',
  '_astro/Player.b2.js':
    'import{a}from"./audio.e5.js";const m=["_astro/lazy.f6.js"];import("./later.g7.js")',
  '_astro/audio.e5.js': 'export const a=1',
  '_astro/lazy.f6.js': '',
  '_astro/later.g7.js': '',
  '_astro/client.c3.js': '',
  // Only the admin page and the dev moodboard use these.
  'admin/index.html': '<astro-island component-url="/_astro/AdminIndex.h8.js"></astro-island>',
  '_astro/AdminIndex.h8.js': '',
  '_astro/moodboard.i9.css': '@font-face{src:url(/_astro/bricolage.j0.woff2)}',
};
const read = (p: string) => files[p] ?? null;

describe('assetRefs', () => {
  it('finds absolute, dep-map, sibling-import and url() references', () => {
    expect(assetRefs(files['_astro/Player.b2.js'] as string).sort()).toEqual([
      '_astro/audio.e5.js',
      '_astro/later.g7.js',
      '_astro/lazy.f6.js',
    ]);
    expect(assetRefs(files['_astro/Base.a1.css'] as string)).toEqual([
      '_astro/inter-latin-wght.d4.woff2',
    ]);
  });
});

describe('reachableAssets', () => {
  it('follows HTML, then scripts and stylesheets, transitively', () => {
    expect([...reachableAssets(['index.html'], read)].sort()).toEqual([
      '_astro/Base.a1.css',
      '_astro/Player.b2.js',
      '_astro/audio.e5.js',
      '_astro/client.c3.js',
      '_astro/inter-latin-wght.d4.woff2',
      '_astro/later.g7.js',
      '_astro/lazy.f6.js',
    ]);
  });
});

describe('keepReachable', () => {
  it('drops the _astro files no precached page reaches and keeps everything else', () => {
    const entries = [
      'index.html',
      'favicon.svg',
      'workbox-1.js',
      '_astro/Base.a1.css',
      '_astro/Player.b2.js',
      '_astro/audio.e5.js',
      '_astro/client.c3.js',
      '_astro/inter-latin-wght.d4.woff2',
      '_astro/AdminIndex.h8.js',
      '_astro/moodboard.i9.css',
      '_astro/bricolage.j0.woff2',
    ].map((url) => ({ url, revision: null }));
    const { kept, dropped } = keepReachable(entries, read);
    expect(dropped.sort()).toEqual([
      '_astro/AdminIndex.h8.js',
      '_astro/bricolage.j0.woff2',
      '_astro/moodboard.i9.css',
    ]);
    expect(kept.map((e) => e.url)).toContain('favicon.svg');
    expect(kept.map((e) => e.url)).toContain('workbox-1.js');
  });
});
