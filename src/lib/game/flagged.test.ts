import { describe, expect, it, vi } from 'vitest';
import type { Flag } from '../../core/flag';
import type { ProgressStorage } from '../progress/storage';
import { MAX_FLAGGED, loadFlagged, postFlag, rememberFlagged } from './flagged';

function memory(initial: string | null = null) {
  let value = initial;
  const s: ProgressStorage & { value: () => string | null } = {
    available: true,
    read: () => value,
    write: (v) => ((value = v), true),
    remove: () => ((value = null), true),
    value: () => value,
  };
  return s;
}

describe('remembered flags', () => {
  it('starts empty and survives garbage', () => {
    expect(loadFlagged(memory())).toEqual([]);
    expect(loadFlagged(memory('{nope'))).toEqual([]);
    expect(loadFlagged(memory('{"a":1}'))).toEqual([]);
    expect(loadFlagged(memory('["a",3,"b"]'))).toEqual(['a', 'b']);
  });

  it('remembers a track once', () => {
    const st = memory();
    rememberFlagged(st, 'a');
    rememberFlagged(st, 'b');
    rememberFlagged(st, 'a');
    expect(loadFlagged(st)).toEqual(['b', 'a']);
  });

  it('keeps the newest 200', () => {
    const st = memory();
    for (let i = 0; i < MAX_FLAGGED + 5; i++) rememberFlagged(st, `t${i}`);
    const ids = loadFlagged(st);
    expect(ids).toHaveLength(MAX_FLAGGED);
    expect(ids[0]).toBe('t5');
    expect(ids.at(-1)).toBe(`t${MAX_FLAGGED + 4}`);
  });
});

describe('postFlag', () => {
  const flag: Flag = {
    track: 't',
    labelled: 'deep-house',
    suggested: 'other',
    source: 'daily',
    date: '2026-12-11',
  };

  it('posts JSON to /api/flag and is true only for 204', async () => {
    const f = vi.fn(async () => new Response(null, { status: 204 }));
    expect(await postFlag(flag, f as unknown as typeof fetch)).toBe(true);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/flag');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual(flag);
  });

  it.each([400, 403, 503])('is false for %i', async (status) => {
    const f = vi.fn(async () => new Response(null, { status }));
    expect(await postFlag(flag, f as unknown as typeof fetch)).toBe(false);
  });

  it('is false when the network fails', async () => {
    const f = vi.fn(async () => {
      throw new Error('offline');
    });
    expect(await postFlag(flag, f as unknown as typeof fetch)).toBe(false);
  });
});
