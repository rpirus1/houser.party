import { expect, test } from '@playwright/test';

/**
 * Security headers and the Content-Security-Policy (SEC-01). The preview server applies
 * `_headers`, so every other spec also runs under the policy; this one fails on any violation the
 * browser reports while the main pages load and their islands start.
 */

const PAGES = [
  '/',
  '/daily/',
  '/practice/',
  '/learn/',
  '/subgenres/',
  '/subgenres/afro-house/',
  '/compare/',
  '/compare/afro-house-vs-organic-house/',
  '/me/',
  '/admin/',
  '/no-such-page/',
];

test('pages send the security headers, with a CSP that has no unsafe script sources', async ({
  request,
}) => {
  for (const path of ['/', '/daily/', '/no-such-page/']) {
    const res = await request.get(path);
    const h = res.headers();
    expect(h['x-content-type-options'], path).toBe('nosniff');
    expect(h['x-frame-options'], path).toBe('DENY');
    expect(h['referrer-policy'], path).toBe('strict-origin-when-cross-origin');
    expect(h['strict-transport-security'], path).toContain('max-age=');
    expect(h['permissions-policy'], path).toContain('camera=()');
    const csp = h['content-security-policy'] ?? '';
    expect(csp, path).toContain("frame-ancestors 'none'");
    expect(csp, path).toMatch(/script-src 'self'( 'sha256-[A-Za-z0-9+/=]+')+;/);
    expect(csp, path).not.toContain('__CONTENT_SECURITY_POLICY__');
    expect(csp, path).not.toContain('unsafe-eval');
  }
});

for (const path of PAGES) {
  test(`no CSP violation on ${path}`, async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __csp: string[] };
      w.__csp = [];
      document.addEventListener('securitypolicyviolation', (e) =>
        w.__csp.push(
          `${e.violatedDirective} ${e.blockedURI} at ${e.sourceFile}:${e.lineNumber}:${e.columnNumber} ${e.sample}`,
        ),
      );
    });
    const blocked: string[] = [];
    page.on('console', (m) => {
      if (/Content Security Policy/i.test(m.text())) blocked.push(m.text());
    });
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const violations = await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
    expect([...violations, ...blocked]).toEqual([]);
  });
}

test('the public preview API resolves only tracks in the content', async ({ request }) => {
  // dz:1 is a real Deezer id but no Houser track: refused without a provider call.
  const res = await request.get('/api/previews?ids=dz:1');
  expect(res.status()).toBe(200);
  expect(res.headers()['x-content-type-options']).toBe('nosniff');
  expect(await res.json()).toEqual({ previews: {}, missing: ['dz:1'], cached: [] });

  const long = await request.get('/api/previews?ids=dz:1|it:2|dz:3');
  expect(long.status()).toBe(400);
});

test('the flag API accepts only tracks in the content', async ({ request, baseURL }) => {
  const res = await request.post('/api/flag', {
    headers: { origin: baseURL ?? '', 'content-type': 'application/json' },
    data: JSON.stringify({
      track: 'not-a-houser-track',
      labelled: 'afro-house',
      suggested: 'organic-house',
      source: 'daily',
      date: '2026-12-16',
    }),
  });
  expect(res.status()).toBe(400);
  expect(await res.json()).toEqual({ error: 'unknown track' });
});

test('the admin previews route needs the Access sign-in', async ({ request }) => {
  const res = await request.get('/api/admin/previews?ids=dz:1');
  expect(res.status()).toBe(401);
});
