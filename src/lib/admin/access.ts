/**
 * Cloudflare Access check for `/api/admin/*` (P-01a, D59).
 *
 * Access sits in front of houser.party/admin and /api/admin and adds a signed JWT to every request
 * it lets through (`Cf-Access-Jwt-Assertion`). It does not cover the workers.dev and preview
 * hostnames, which reach the same Worker directly, so the Worker verifies the token itself and
 * that check is what protects those addresses:
 *
 *   RS256 signature against the team's keys (`https://<team>/cdn-cgi/access/certs`, cached per
 *   isolate, Web Crypto only), `iss` = the team domain, `aud` includes the application's AUD tag,
 *   `exp` and `nbf` valid, `email` on the allow-list.
 *
 * Anything else is a failure, and callers answer a bare 401: no detail on why. A deployment whose
 * settings are still the placeholders in `wrangler.jsonc`, or have no ADMIN_EMAILS secret, denies
 * everything.
 */

export interface AccessConfig {
  /** e.g. `houser.cloudflareaccess.com` */
  teamDomain: string;
  /** The application's AUD tag from Zero Trust → Access → Applications. */
  aud: string;
  /** Allowed sign-in emails, comma separated. */
  adminEmails: string;
}

export interface AccessDeps {
  fetch?: typeof fetch;
  /** Seconds since the epoch. */
  now?: () => number;
}

interface Jwk {
  kid?: string;
  kty?: string;
  alg?: string;
  n?: string;
  e?: string;
}

/** Placeholder (or empty) settings count as "not configured": nothing is allowed through. */
const unset = (v: string | undefined) => !v || v.trim() === '' || /replace/i.test(v);
const TEAM_DOMAIN_RE = /^[a-z0-9][a-z0-9-]*\.cloudflareaccess\.com$/i;

/** Tolerance for clocks that differ a little. */
const LEEWAY_SECONDS = 60;
const KEYS_TTL_MS = 60 * 60 * 1000;
/** A token with an unknown `kid` may refetch the keys, but not more often than this. */
const KEYS_REFETCH_MIN_MS = 60 * 1000;

interface KeyCache {
  keys: Map<string, CryptoKey>;
  fetchedAt: number;
}
// Per isolate, keyed by team domain.
const cache = new Map<string, KeyCache>();

/** Test hook: forget the cached keys. */
export function resetAccessKeyCache(): void {
  cache.clear();
}

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), '='));
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function parseJson(bytes: Uint8Array): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof v === 'object' && v !== null && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function loadKeys(
  teamDomain: string,
  doFetch: typeof fetch,
  nowMs: number,
): Promise<Map<string, CryptoKey>> {
  const res = await doFetch(`https://${teamDomain}/cdn-cgi/access/certs`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`certs ${res.status}`);
  const body = (await res.json()) as { keys?: Jwk[] };
  const keys = new Map<string, CryptoKey>();
  for (const jwk of body.keys ?? []) {
    if (jwk.kty !== 'RSA' || !jwk.kid || !jwk.n || !jwk.e) continue;
    keys.set(
      jwk.kid,
      await crypto.subtle.importKey(
        'jwk',
        { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify'],
      ),
    );
  }
  cache.set(teamDomain, { keys, fetchedAt: nowMs });
  return keys;
}

async function keyFor(
  teamDomain: string,
  kid: string,
  doFetch: typeof fetch,
  nowMs: number,
): Promise<CryptoKey | undefined> {
  const hit = cache.get(teamDomain);
  if (hit && nowMs - hit.fetchedAt < KEYS_TTL_MS) {
    const key = hit.keys.get(kid);
    if (key) return key;
    // Unknown kid: Cloudflare may have rotated the keys. Look again, but not on every request.
    if (nowMs - hit.fetchedAt < KEYS_REFETCH_MIN_MS) return undefined;
  }
  return (await loadKeys(teamDomain, doFetch, nowMs)).get(kid);
}

/**
 * Returns the signed-in email when `token` is a valid Access token for this application and the
 * email is allowed; otherwise `null`. Never throws.
 */
export async function verifyAccessJwt(
  token: string | null | undefined,
  config: AccessConfig,
  deps: AccessDeps = {},
): Promise<{ email: string } | null> {
  try {
    const { teamDomain, aud } = config;
    const allowed = config.adminEmails
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e !== '' && !/replace/i.test(e));
    if (unset(teamDomain) || unset(aud) || !TEAM_DOMAIN_RE.test(teamDomain)) return null;
    if (allowed.length === 0 || !token) return null;

    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [h, p, sig] = parts as [string, string, string];
    const header = parseJson(b64urlToBytes(h));
    const claims = parseJson(b64urlToBytes(p));
    if (!header || !claims) return null;
    // Only RS256 and only a named key: never what the token's header asks for beyond that.
    if (header['alg'] !== 'RS256' || typeof header['kid'] !== 'string') return null;

    const doFetch = deps.fetch ?? fetch;
    const nowMs = deps.now ? deps.now() * 1000 : Date.now();
    const key = await keyFor(teamDomain.toLowerCase(), header['kid'], doFetch, nowMs);
    if (!key) return null;
    const ok = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      b64urlToBytes(sig),
      new TextEncoder().encode(`${h}.${p}`),
    );
    if (!ok) return null;

    const now = nowMs / 1000;
    const exp = claims['exp'];
    const nbf = claims['nbf'];
    if (typeof exp !== 'number' || exp + LEEWAY_SECONDS <= now) return null;
    if (nbf !== undefined && (typeof nbf !== 'number' || nbf - LEEWAY_SECONDS > now)) return null;
    if (claims['iss'] !== `https://${teamDomain.toLowerCase()}`) return null;
    const tokenAud = claims['aud'];
    const auds = Array.isArray(tokenAud) ? tokenAud : [tokenAud];
    if (!auds.includes(aud)) return null;
    const email = claims['email'];
    if (typeof email !== 'string' || !allowed.includes(email.trim().toLowerCase())) return null;
    return { email };
  } catch {
    return null;
  }
}
