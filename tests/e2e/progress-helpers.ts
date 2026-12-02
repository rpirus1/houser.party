/**
 * Shared helpers for the progress and practice specs (W2-07). Everything is local: the preview
 * API, the audio files and `/api/e` are answered by the test, so nothing reaches Deezer or the
 * analytics dataset. The e2e build writes fixture daily games and a practice catalogue from the
 * approved content (`pnpm build:e2e`).
 */
import { expect, type Page } from '@playwright/test';

export const STORAGE_KEY = 'houser:progress';

const RATE = 8000;
const SECONDS = 30;

/** A 30 s 8-bit mono sine WAV. */
function wav(freq: number): Buffer {
  const n = RATE * SECONDS;
  const buf = Buffer.alloc(44 + n);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24);
  buf.writeUInt32LE(RATE, 28);
  buf.writeUInt16LE(1, 32);
  buf.writeUInt16LE(8, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i++) {
    buf[44 + i] = 128 + Math.round(60 * Math.sin((2 * Math.PI * freq * i) / RATE));
  }
  return buf;
}

/** Answer `/api/previews` with local WAV URLs and serve those files. */
export async function mockAudio(page: Page): Promise<void> {
  await page.route('**/__audio/*.wav', (route) => {
    const body = wav(220);
    return route.fulfill({
      status: 200,
      headers: { 'content-type': 'audio/wav', 'access-control-allow-origin': '*' },
      body,
    });
  });
  await page.route('**/api/previews*', (route) => {
    const ids = (new URL(route.request().url()).searchParams.get('ids') ?? '').split(',');
    const previews = Object.fromEntries(
      ids.map((id) => [
        id,
        {
          url: `/__audio/${id.replace(/\D/g, '')}.wav`,
          expiresAt: Date.now() + 15 * 60_000,
          duration: SECONDS,
          source: 'deezer',
        },
      ]),
    );
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'cache-control': 'no-store' },
      body: JSON.stringify({ previews, missing: [], cached: [] }),
    });
  });
}

export interface Beacon {
  body: Record<string, unknown>;
}

/** Answer `/api/e` with 204 and record each body the page sends. */
export async function captureBeacons(page: Page): Promise<Beacon[]> {
  const beacons: Beacon[] = [];
  await page.route('**/api/e', (route) => {
    beacons.push({
      body: JSON.parse(route.request().postData() ?? 'null') as Record<string, unknown>,
    });
    return route.fulfill({ status: 204 });
  });
  return beacons;
}

/** `YYYY-MM-DD` + days, in UTC. */
export const addDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Today in UTC: specs run with `timezoneId: 'UTC'`, so it is also the page's local date. */
export const utcToday = (): string => new Date().toISOString().slice(0, 10);

export interface DailyRound {
  answer: string;
  options: string[];
  hint: string | null;
  trackId: string;
}

export async function fetchToday(page: Page): Promise<DailyRound[]> {
  const res = await page.request.get(`/daily/${utcToday()}.json`);
  expect(res.ok(), "today's fixture game exists").toBe(true);
  return ((await res.json()) as { rounds: DailyRound[] }).rounds;
}

/**
 * Plays today's daily by pointer. `wrong` lists the round numbers (1-based) answered wrongly,
 * `like` the rounds liked at the reveal. Ends on the score screen.
 */
export async function playDaily(
  page: Page,
  opts: { wrong?: number[]; like?: number[] } = {},
): Promise<DailyRound[]> {
  const rounds = await fetchToday(page);
  await page.goto('/daily');
  await page.getByRole('button', { name: /^Play today/ }).click();
  for (const [i, round] of rounds.entries()) {
    await expect(page.getByTestId('round')).toBeVisible();
    const wrongPick = round.options.find((o) => o !== round.answer) as string;
    await page
      .getByTestId(`option-${opts.wrong?.includes(i + 1) ? wrongPick : round.answer}`)
      .click();
    await expect(page.getByTestId('reveal')).toBeVisible();
    if (opts.like?.includes(i + 1)) {
      await page.getByTestId('like').click();
      await expect(page.getByTestId('like')).toHaveAttribute('aria-pressed', 'true');
    }
    await page.getByTestId('next').click();
  }
  await expect(page.getByTestId('score')).toBeVisible();
  return rounds;
}

/** Put a progress document in localStorage before the page loads (only when none is stored yet). */
export async function seedProgress(page: Page, doc: unknown): Promise<void> {
  await page.addInitScript(
    ([key, json]) => {
      if (!localStorage.getItem(key as string)) localStorage.setItem(key as string, json as string);
    },
    [STORAGE_KEY, JSON.stringify(doc)],
  );
}

/** A v2 day record with `score` correct answers out of 5, for seeding. */
export function dayRecord(score: number, answer = 'deep-house') {
  return {
    score,
    rounds: Array.from({ length: 5 }, (_, i) => ({
      answer,
      picked: i < score ? answer : 'tech-house',
      correct: i < score,
      hint: false,
    })),
  };
}

export function progressDoc(
  days: Record<string, ReturnType<typeof dayRecord>>,
  firstPlayed: string | null,
) {
  return {
    version: 2,
    firstPlayed,
    days,
    ear: {},
    taste: { dna: null, mix: {}, weight: 0, mixWeight: 0, count: 0 },
    likes: [],
  };
}

/** Make `localStorage` throw on access, as in a browser that blocks site data. */
export async function blockStorage(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
  });
}
