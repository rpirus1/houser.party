import { describe, expect, it } from 'vitest';
import { CATALOG_URL, loadCatalog, parseCatalog } from './catalog';

const doc = {
  version: 1,
  tracks: [
    { id: 'a', title: 'A', artist: 'X', answer: 'deep-house', providers: { deezer_id: 5 } },
    { id: 'b', answer: 'tech-house', providers: { itunes_id: 7, isrc: 'ignored' } },
  ],
};

const res = (body: unknown, init: { ok?: boolean } = {}): Response =>
  ({
    ok: init.ok ?? true,
    json: () => (body instanceof Error ? Promise.reject(body) : Promise.resolve(body)),
  }) as unknown as Response;

describe('parseCatalog', () => {
  it('reads tracks and keeps only the provider ids a preview lookup needs', () => {
    expect(parseCatalog(doc)).toEqual([
      { id: 'a', title: 'A', artist: 'X', answer: 'deep-house', providers: { deezer_id: 5 } },
      { id: 'b', answer: 'tech-house', providers: { itunes_id: 7 } },
    ]);
  });

  it('rejects other versions and shapes', () => {
    expect(parseCatalog({ ...doc, version: 2 })).toBeNull();
    expect(parseCatalog({ version: 1 })).toBeNull();
    expect(parseCatalog(null)).toBeNull();
    expect(parseCatalog('<html>')).toBeNull();
  });

  it('skips broken and duplicate entries', () => {
    const tracks = parseCatalog({
      version: 1,
      tracks: [
        null,
        { id: 'a' },
        { id: 'a', answer: 'x' },
        { id: 'a', answer: 'y' },
        { answer: 'z' },
      ],
    });
    expect(tracks).toEqual([{ id: 'a', answer: 'x', providers: {} }]);
  });
});

describe('loadCatalog', () => {
  it('loads the catalogue', async () => {
    const calls: string[] = [];
    const r = await loadCatalog((u) => {
      calls.push(u);
      return Promise.resolve(res(doc));
    });
    expect(calls).toEqual([CATALOG_URL]);
    expect(r.kind).toBe('ok');
  });

  it('a missing file, a fallback page or an empty catalogue is "none", not an error', async () => {
    expect(await loadCatalog(() => Promise.resolve(res(null, { ok: false })))).toEqual({
      kind: 'none',
    });
    expect(await loadCatalog(() => Promise.resolve(res(new SyntaxError('html'))))).toEqual({
      kind: 'none',
    });
    expect(await loadCatalog(() => Promise.resolve(res({ version: 1, tracks: [] })))).toEqual({
      kind: 'none',
    });
  });

  it('a network failure is an error', async () => {
    const r = await loadCatalog(() => Promise.reject(new TypeError('offline')));
    expect(r.kind).toBe('error');
  });
});
