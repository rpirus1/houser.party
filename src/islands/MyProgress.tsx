/**
 * `/me` (W2-07): a guest's progress, read from this device only. Streak and days played, the ear
 * profile (accuracy per subgenre, D14), the taste DNA (from likes, D14) in the same radar as the
 * game's reveal, liked subgenres, and a reset. Nothing here is sent anywhere. Loaded with
 * `client:only`: there is nothing to render on the server.
 */
import { useEffect, useState } from 'react';
import { mixEntries } from '../core/types';
import { daysPlayed, streak } from '../core/progress';
import { localDate } from '../lib/game/date';
import { useProgress } from '../lib/progress/react';
import { progress } from '../lib/progress/store';
import DnaOverlay from './game/DnaOverlay';
import { makeInfo, type SubgenreInfo } from './game/info';
import { btn, btnGhost, panel } from './game/styles';
import EarTable, { percent } from './me/EarTable';
import ResetProgress from './me/ResetProgress';

interface Props {
  subgenres: readonly SubgenreInfo[];
}

export default function MyProgress({ subgenres }: Props) {
  const { state, status } = useProgress();
  useEffect(() => {
    progress().load();
  }, []);
  const info = makeInfo(subgenres);
  const [wasReset, setWasReset] = useState(false);

  if (!status.loaded) {
    return (
      <p role="status" className="text-text-muted">
        Loading your progress&hellip;
      </p>
    );
  }

  const run = streak(state, localDate());
  const days = daysPlayed(state);
  const answered = Object.values(state.ear).reduce((n, e) => n + e.total, 0);
  const correct = Object.values(state.ear).reduce((n, e) => n + e.correct, 0);
  const empty = days === 0 && answered === 0 && state.likes.length === 0;

  const likedBy = new Map<string, number>();
  for (const l of state.likes) likedBy.set(l.subgenre, (likedBy.get(l.subgenre) ?? 0) + 1);
  const liked = [...likedBy].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const mix = mixEntries(state.taste.mix).slice(0, 5);

  return (
    <div className="flex flex-col gap-6" data-testid="me" data-empty={empty}>
      {!status.persistent && (
        <p className="m-0 text-text-muted" role="note" data-testid="not-saved">
          Your progress won&rsquo;t be saved: this browser blocks storage on the device. What you do
          here lasts until you close the page.
        </p>
      )}
      {wasReset && (
        <p className="m-0 font-semibold" role="status" data-testid="reset-done">
          Your progress was deleted from this device.
        </p>
      )}
      {status.notice === 'reset' && (
        <p className="m-0 text-text-muted" role="status" data-testid="notice-reset">
          Saved progress on this device could not be read, so it was reset.
        </p>
      )}

      {empty ? (
        <section className={panel} aria-labelledby="empty-h" data-testid="me-empty">
          <h2 id="empty-h" className="m-0 text-2xl font-semibold">
            Nothing here yet
          </h2>
          <p className="mt-3 max-w-prose text-text-muted">
            Play the daily game to start a streak and build your ear profile. Tap &ldquo;I like
            this&rdquo; after a round and your taste DNA appears here. All of it stays on this
            device.
          </p>
          <p className="mt-5 flex flex-wrap gap-3">
            <a href="/daily" className={btn}>
              Play the daily game
            </a>
            <a href="/practice" className={btnGhost}>
              Practise
            </a>
          </p>
        </section>
      ) : (
        <>
          <section className={panel} aria-labelledby="stats-h" data-testid="me-stats">
            <h2 id="stats-h" className="m-0 text-2xl font-semibold">
              Your streak
            </h2>
            <dl className="mt-4 mb-0 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat
                label="Current streak"
                value={run.current}
                unit={run.current === 1 ? 'day' : 'days'}
                id="streak"
              />
              <Stat
                label="Best streak"
                value={run.best}
                unit={run.best === 1 ? 'day' : 'days'}
                id="best"
              />
              <Stat label="Days played" value={days} unit={days === 1 ? 'day' : 'days'} id="days" />
              <Stat
                label="Answered"
                value={answered}
                unit={answered > 0 ? `${percent(correct / answered)}% right` : ''}
                id="answered"
              />
            </dl>
            <p className="mt-4 mb-0 text-sm text-text-muted">
              The streak counts days with a finished daily game. Practice builds your ear profile
              but not the streak.
            </p>
          </section>

          <section className={panel} aria-labelledby="ear-h" data-testid="me-ear">
            <h2 id="ear-h" className="m-0 text-2xl font-semibold">
              Your ear
            </h2>
            {answered > 0 ? (
              <div className="mt-4">
                <EarTable ear={state.ear} info={info} />
              </div>
            ) : (
              <p className="mt-3 mb-0 text-text-muted">
                Answer a few rounds and your accuracy per subgenre shows up here.
              </p>
            )}
            <p className="mt-4 mb-0">
              <a href="/practice">Practise a subgenre pair</a>
            </p>
          </section>

          <section className={panel} aria-labelledby="taste-h" data-testid="me-taste">
            <h2 id="taste-h" className="m-0 text-2xl font-semibold">
              Your taste DNA
            </h2>
            {state.taste.dna ? (
              <>
                <p className="mt-3 max-w-prose text-text-muted">
                  The average sound of the {state.likes.length === 1 ? 'track' : 'tracks'} you
                  liked, with recent likes counting a little more. It is separate from how well you
                  recognise a style.
                </p>
                <div className="mt-4">
                  <DnaOverlay
                    seriesName="Taste"
                    answer={{ label: 'your liked tracks', dna: state.taste.dna }}
                  />
                </div>
                {mix.length > 0 ? (
                  <p className="mt-4 mb-0" data-testid="taste-mix">
                    Closest styles:{' '}
                    {mix.map(([slug, share], i) => (
                      <span key={slug}>
                        {i > 0 ? ', ' : ''}
                        <a href={`/subgenres/${slug}`}>{info(slug).name}</a> {percent(share)}%
                      </span>
                    ))}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="mt-3 mb-0 max-w-prose text-text-muted">
                Tap &ldquo;I like this&rdquo; after a round and your taste DNA appears here.
              </p>
            )}
          </section>

          <section className={panel} aria-labelledby="liked-h" data-testid="me-liked">
            <h2 id="liked-h" className="m-0 text-2xl font-semibold">
              Subgenres you liked
            </h2>
            {liked.length > 0 ? (
              <ul className="mt-4 mb-0 flex list-none flex-col gap-2 p-0">
                {liked.map(([slug, n]) => (
                  <li key={slug} data-testid={`liked-${slug}`}>
                    <a href={`/subgenres/${slug}`}>{info(slug).name}</a>{' '}
                    <span className="text-text-muted">
                      ({n} {n === 1 ? 'track' : 'tracks'})
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 mb-0 text-text-muted">No likes yet.</p>
            )}
          </section>

          <section className={panel} aria-labelledby="reset-h" data-testid="me-reset">
            <h2 id="reset-h" className="m-0 text-2xl font-semibold">
              Your data
            </h2>
            <p className="mt-3 max-w-prose text-text-muted">
              Everything above is stored in this browser only. It is not sent anywhere, and it is
              not shared between devices.
            </p>
            <div className="mt-4">
              <ResetProgress
                onReset={() => {
                  progress().reset();
                  setWasReset(true);
                }}
              />
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  unit,
  id,
}: {
  label: string;
  value: number;
  unit: string;
  id: string;
}) {
  return (
    <div className="rounded-md bg-surface-overlay p-3">
      <dt className="text-sm text-text-muted">{label}</dt>
      <dd className="m-0">
        <strong className="text-3xl tabular-nums" data-testid={`stat-${id}`}>
          {value}
        </strong>{' '}
        <span className="text-text-muted">{unit}</span>
      </dd>
    </div>
  );
}
