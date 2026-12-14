/**
 * The ear profile (D14: accuracy per subgenre, from the daily game and practice) as a table with a
 * bar in each row. The number and the bar carry the same value, so colour is never the only signal
 * and a screen reader gets the table (the bar and the tiny Star are decorative).
 */
import { earSummary, type EarProfile } from '../../core/profile';
import SoundDna from '../dna/SoundDna';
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
      <table className="w-full border-collapse text-left" data-testid="ear-table">
        <caption className="pb-3 text-left text-sm text-text-muted">
          How often you named each subgenre correctly, best first. Daily game and practice both
          count.
        </caption>
        <thead>
          <tr className="border-b-2 border-current">
            <th scope="col" className="py-2 pr-4 font-semibold">
              Subgenre
            </th>
            <th scope="col" className="py-2 pr-4 text-right font-semibold max-sm:hidden">
              Correct
            </th>
            <th scope="col" className="py-2 pr-4 text-right font-semibold max-sm:hidden">
              Answered
            </th>
            <th scope="col" className="py-2 font-semibold">
              Accuracy
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const pct = percent(r.accuracy);
            const sub = info(r.subgenre);
            return (
              <tr
                key={r.subgenre}
                className="border-b border-border"
                data-testid={`ear-${r.subgenre}`}
              >
                <th scope="row" className="py-2 pr-4 font-medium">
                  <span className="flex items-center gap-3">
                    <span className="w-7 flex-none" aria-hidden="true">
                      <SoundDna
                        dna={sub.dna}
                        bpm={sub.bpm ?? 120}
                        label={sub.name}
                        motion="none"
                        tone={i % 2 ? 'green' : 'pink'}
                      />
                    </span>
                    <a href={`/subgenres/${sub.slug}/`}>{sub.name}</a>
                  </span>
                </th>
                <td className="py-2 pr-4 text-right tabular-nums max-sm:hidden">{r.correct}</td>
                <td className="py-2 pr-4 text-right tabular-nums max-sm:hidden">{r.total}</td>
                <td className="py-2">
                  <span className="flex items-center gap-3">
                    <span aria-hidden="true" className="me-bar">
                      <span style={{ width: `${pct}%` }} />
                    </span>
                    <span className="font-semibold tabular-nums">{pct}%</span>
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
