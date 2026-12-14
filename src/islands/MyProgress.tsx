/**
 * `/me` (W2-07, P-02 step 4f): a guest's progress, read from this device only, as flyer panels.
 * The streak as big numbers (pink), the ear profile (accuracy per subgenre, D14) as a table with a
 * tiny Star and a bar per row (paper), the taste DNA (from likes, D14) as a labelled Star with its
 * closest styles (green), liked subgenres as Star pills, and a reset. Nothing here is sent
 * anywhere. Loaded with `client:only`: there is nothing to render on the server.
 */
import { useEffect, useState } from 'react';
import { mixEntries } from '../core/types';
import { daysPlayed, streak } from '../core/progress';
import { localDate } from '../lib/game/date';
import { useProgress } from '../lib/progress/react';
import { progress } from '../lib/progress/store';
import SoundDna from './dna/SoundDna';
import { makeInfo, type SubgenreInfo } from './game/info';
import EarTable, { percent } from './me/EarTable';
import PanelGrain from './PanelGrain';
import ResetProgress from './me/ResetProgress';
import StarPill from './me/StarPill';

interface Props {
  subgenres: readonly SubgenreInfo[];
}

/** The tempo dimension back to BPM (0 = 110, 10 = 135; see /learn), for the Star's motion. */
const bpmOfTempo = (tempo: number): number => Math.round(110 + tempo * 2.5);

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
        <section className="panel panel-paper" aria-labelledby="empty-h" data-testid="me-empty">
          <PanelGrain />
          <h2 id="empty-h" className="text-display-md m-0">
            Nothing here yet
          </h2>
          <p className="mt-3 max-w-prose">
            Play the daily game to start a streak and build your ear profile. Tap &ldquo;I like
            this&rdquo; after a round and your taste DNA appears here. All of it stays on this
            device.
          </p>
          <p className="mt-6 mb-0 flex flex-wrap gap-3">
            <a href="/daily/" className="btn btn-primary">
              Play the daily game
            </a>
            <a href="/practice/" className="btn btn-secondary">
              Practise
            </a>
          </p>
        </section>
      ) : (
        <>
          {/* 1. The streak, big. */}
          <section className="panel panel-pink" aria-labelledby="stats-h" data-testid="me-stats">
            <PanelGrain />
            <h2 id="stats-h" className="text-display-md m-0">
              Your streak
            </h2>
            <dl className="me-stats">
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
            <p className="mt-5 mb-0 text-sm">
              The streak counts days with a finished daily game. Practice builds your ear profile
              but not the streak.
            </p>
          </section>

          {/* 2. The ear. */}
          <section className="panel panel-paper" aria-labelledby="ear-h" data-testid="me-ear">
            <PanelGrain />
            <h2 id="ear-h" className="text-display-md m-0">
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
            <p className="mt-6 mb-0">
              <a href="/practice/" className="btn btn-secondary btn-sm">
                Practise a subgenre pair
              </a>
            </p>
          </section>

          {/* 3. The taste. */}
          <section className="panel panel-green" aria-labelledby="taste-h" data-testid="me-taste">
            <PanelGrain />
            {state.taste.dna ? (
              <div className="me-taste">
                <div className="me-taste__star" data-testid="taste-star">
                  <SoundDna
                    dna={state.taste.dna}
                    bpm={bpmOfTempo(state.taste.dna.tempo)}
                    label="Your taste"
                    labels
                  />
                </div>
                <div>
                  <h2 id="taste-h" className="text-display-md m-0">
                    Your taste DNA
                  </h2>
                  <p className="mt-3 mb-0 max-w-prose">
                    The average sound of the {state.likes.length === 1 ? 'track' : 'tracks'} you
                    liked, with recent likes counting a little more. It is separate from how well
                    you recognise a style.
                  </p>
                  {mix.length > 0 ? (
                    <div className="mt-5" data-testid="taste-mix">
                      <h3 className="eyebrow m-0">Closest styles</h3>
                      <ul className="learn-styles">
                        {mix.map(([slug, share], i) => (
                          <li key={slug}>
                            <StarPill
                              sub={info(slug)}
                              tone={i % 2 ? 'green' : 'pink'}
                              extra={`${percent(share)}%`}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : (
              <>
                <h2 id="taste-h" className="text-display-md m-0">
                  Your taste DNA
                </h2>
                <p className="mt-3 mb-0 max-w-prose">
                  Tap &ldquo;I like this&rdquo; after a round and your taste DNA appears here.
                </p>
              </>
            )}
          </section>

          {/* 4. Likes. */}
          <section aria-labelledby="liked-h" data-testid="me-liked">
            <h2 id="liked-h" className="text-display-md m-0">
              Subgenres you liked
            </h2>
            {liked.length > 0 ? (
              <ul className="learn-styles">
                {liked.map(([slug, n], i) => (
                  <li key={slug} data-testid={`liked-${slug}`}>
                    <StarPill
                      sub={info(slug)}
                      tone={i % 2 ? 'green' : 'pink'}
                      extra={`${n} ${n === 1 ? 'track' : 'tracks'}`}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 mb-0 text-text-muted">No likes yet.</p>
            )}
          </section>

          {/* 5. The data. */}
          <section className="panel panel-dark" aria-labelledby="reset-h" data-testid="me-reset">
            <h2 id="reset-h" className="text-display-sm m-0">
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
    <div className="me-stat">
      <dt className="eyebrow">{label}</dt>
      <dd className="m-0">
        <strong className="me-stat__value" data-testid={`stat-${id}`}>
          {value}
        </strong>{' '}
        <span className="text-sm">{unit}</span>
      </dd>
    </div>
  );
}
