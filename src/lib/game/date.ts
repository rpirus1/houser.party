/**
 * Date helpers for the daily game. The day a player gets is their **local** calendar day (D8, D28),
 * never the UTC one, so a player in UTC+2 gets the new game at their own midnight.
 */

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** `YYYY-MM-DD` in the device's local time zone. */
export function localDate(now: Date = new Date()): string {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` as a day number (UTC midnight / 86 400 000), or `null` if it is not a real date. */
function dayNumber(date: string): number | null {
  if (!DATE_RE.test(date)) return null;
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== date) return null;
  return ms / 86_400_000;
}

export const isValidDate = (date: string): boolean => dayNumber(date) !== null;

/** The date in `dates` closest to `today`; on a tie the earlier one. `null` for an empty list. */
export function nearestDate(dates: readonly string[], today: string): string | null {
  const t = dayNumber(today);
  if (t === null) return null;
  let best: { date: string; dist: number; day: number } | null = null;
  for (const date of dates) {
    const day = dayNumber(date);
    if (day === null) continue;
    const dist = Math.abs(day - t);
    if (!best || dist < best.dist || (dist === best.dist && day < best.day)) {
      best = { date, dist, day };
    }
  }
  return best?.date ?? null;
}
