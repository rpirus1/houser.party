import { describe, expect, it } from 'vitest';
import { readJson } from './http';

describe('readJson', () => {
  it('parses JSON', async () => {
    expect(await readJson(new Response('{"a":1}'))).toEqual({ a: 1 });
  });
  it('turns an HTML error page into a plain sentence with the status', async () => {
    const page = new Response('<!DOCTYPE html><html>Worker exceeded CPU</html>', { status: 503 });
    await expect(readJson(page)).rejects.toThrow(
      'The server could not finish (HTTP 503). Try again.',
    );
  });
});
