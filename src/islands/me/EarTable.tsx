/**
 * The ear profile (D14: accuracy per subgenre, from the daily game and practice) as a table with a
 * bar in each row. The number and the bar carry the same value, so colour is never the only signal
 * and a screen reader gets the table (the bar is decorative).
 */
import { earSummary, type EarProfile } from '../../core/profile';
import type { SubgenreInfo } from '../game/info';

interface Props {
  ear: EarProfile;
  info: (slug: string) => SubgenreInfo;
}

export const percent = (accuracy: number): number => Math.round(accuracy * 100);

export default function EarTable({ ear, info }: Props) {
  const rows = earSummary(ear);
  if (rows.length === 0) return null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-96 border-collapse text-left" data-testid="ear-table">
        <caption className="pb-3 text-left text-text-muted">
          How often you named each subgenre correctly, best first. Daily game and practice both
          count.
        </caption>
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className="py-2 pr-4 font-semibold">
              Subgenre
            </th>
            <th scope="col" className="py-2 pr-4 text-right font-semibold">
              Correct
            </th>
            <th scope="col" className="py-2 pr-4 text-right font-semibold">
              Answered
            </th>
            <th scope="col" className="py-2 font-semibold">
              Accuracy
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const pct = percent(r.accuracy);
            const sub = info(r.subgenre);
            return (
              <tr
                key={r.subgenre}
                className="border-b border-border"
                data-testid={`ear-${r.subgenre}`}
              >
                <th scope="row" className="py-2 pr-4 font-medium">
                  <a href={`/subgenres/${sub.slug}`}>{sub.name}</a>
                </th>
                <td className="py-2 pr-4 text-right tabular-nums">{r.correct}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{r.total}</td>
                <td className="py-2">
                  <span className="flex items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="block h-3 w-28 overflow-hidden rounded-full border border-text-muted bg-surface-overlay"
                    >
                      <span className="block h-full bg-accent" style={{ width: `${pct}%` }} />
                    </span>
                    <span className="tabular-nums">{pct}%</span>
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
