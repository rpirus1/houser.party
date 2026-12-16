/**
 * /admin/metrics/ (MET-01, D72): product metrics from Workers Analytics Engine. Reads
 * `/api/admin/metrics`, which runs fixed queries and returns chart-ready numbers; this island only
 * draws them. One row of filters scopes everything: range, bots, own visits.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MetricsModel } from '../../lib/admin/metrics-model';
import {
  Card,
  RankedBars,
  StatTile,
  TimeChart,
  formatValue,
  rankedTable,
  seriesTable,
  type ChartSeries,
} from './metrics/charts';
import './metrics/metrics.css';

type Answer = MetricsModel & { cached?: boolean; via?: string };
type Breakdown = 'pages' | 'countries' | 'devices' | 'sources';

const BREAKDOWNS: { id: Breakdown; label: string }[] = [
  { id: 'pages', label: 'Page' },
  { id: 'countries', label: 'Country' },
  { id: 'devices', label: 'Device' },
  { id: 'sources', label: 'Source' },
];

const RANGES = [1, 7, 30, 90] as const;
const rangeName = (r: number) => (r === 1 ? '24 hours' : `${r} days`);

export default function MetricsDashboard() {
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [bots, setBots] = useState(false);
  const [mine, setMine] = useState(false);
  const [data, setData] = useState<Answer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [breakdown, setBreakdown] = useState<Breakdown>('pages');
  const request = useRef(0);

  const load = useCallback(
    async (fresh = false) => {
      const id = ++request.current;
      setLoading(true);
      setError(null);
      const params = new URLSearchParams({
        days: String(days),
        bots: bots ? '1' : '0',
        mine: mine ? '1' : '0',
      });
      if (fresh) params.set('fresh', '1');
      try {
        const res = await fetch(`/api/admin/metrics?${params.toString()}`, {
          headers: { Accept: 'application/json' },
        });
        const body = (await res.json().catch(() => null)) as (Answer & { error?: string }) | null;
        if (id !== request.current) return;
        if (!res.ok || !body || body.error) {
          setError(body?.error ?? `The metrics could not be loaded (HTTP ${res.status}).`);
        } else {
          setData(body);
        }
      } catch {
        if (id === request.current)
          setError('The metrics could not be loaded. Check the connection.');
      } finally {
        if (id === request.current) setLoading(false);
      }
    },
    [days, bots, mine],
  );

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="viz-root" data-testid="metrics">
      <div className="viz-filters" role="group" aria-label="Filters">
        <div className="viz-seg" role="radiogroup" aria-label="Range">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={days === r}
              onClick={() => setDays(r)}
            >
              {rangeName(r)}
            </button>
          ))}
        </div>
        <label className="viz-switch">
          <input type="checkbox" checked={bots} onChange={(e) => setBots(e.target.checked)} />
          Show bot traffic
        </label>
        <label className="viz-switch">
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
          Include my visits
        </label>
        <button
          type="button"
          className="viz-toggle"
          onClick={() => void load(true)}
          disabled={loading}
        >
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      {error ? (
        <div className="viz-error" role="alert">
          <p>{error}</p>
          <button type="button" className="viz-toggle" onClick={() => void load(true)}>
            Try again
          </button>
        </div>
      ) : null}

      {data ? (
        <div className={loading ? 'viz-body viz-body--loading' : 'viz-body'} aria-busy={loading}>
          <Dashboard data={data} breakdown={breakdown} setBreakdown={setBreakdown} />
          <p className="viz-foot">
            {data.granularity === 'hour'
              ? 'Hours are in your time zone; the last hour is still running. '
              : 'Days are UTC. '}
            Every number counts events, not people: Houser has no visitor id.{' '}
            {data.cached ? 'From the 5-minute cache. ' : ''}Updated{' '}
            {new Date(data.generatedAt).toLocaleTimeString('en-GB', {
              hour: '2-digit',
              minute: '2-digit',
            })}
            .
          </p>
        </div>
      ) : loading && !error ? (
        <p className="viz-none">Loading metrics…</p>
      ) : null}
    </div>
  );
}

function Dashboard({
  data,
  breakdown,
  setBreakdown,
}: {
  data: Answer;
  breakdown: Breakdown;
  setBreakdown: (b: Breakdown) => void;
}) {
  const { dates, traffic, funnel, players, learning, engagement, agents } = data;
  const per = data.granularity === 'hour' ? 'hour' : 'day';
  const trafficSeries: ChartSeries[] = traffic[breakdown];
  const hiddenBots =
    agents.daily.find((s) => s.key === 'bot')?.values.reduce((a, b) => a + b, 0) ?? 0;

  return (
    <>
      <section aria-labelledby="m-headline">
        <h2 id="m-headline" className="viz-h2">
          Last {rangeName(data.days)}
        </h2>
        <div className="viz-tiles">
          {data.kpis.map((k) => (
            <StatTile key={k.id} {...k} previousKept={data.previousComplete} />
          ))}
        </div>
        {!data.previousComplete ? (
          <p className="viz-note">
            Analytics Engine keeps three months, so there is no full previous period to compare
            with.
          </p>
        ) : null}
      </section>

      <section aria-labelledby="m-funnel">
        <h2 id="m-funnel" className="viz-h2">
          Daily game funnel
        </h2>
        <div className="viz-grid">
          <Card
            title="Started → shared"
            subtitle="Each step as a share of the one before"
            table={rankedTable(funnel.steps, 'Games')}
          >
            <RankedBars items={funnel.steps} />
          </Card>
          <Card title={`Funnel by ${per}`} table={seriesTable(dates, funnel.daily)}>
            <TimeChart
              labels={dates}
              series={funnel.daily}
              kind="line"
              title={`Funnel steps by ${per}`}
            />
          </Card>
        </div>
      </section>

      <section aria-labelledby="m-traffic">
        <h2 id="m-traffic" className="viz-h2">
          Traffic
        </h2>
        <div className="viz-grid">
          <Card
            wide
            title={`Page views by ${per}`}
            subtitle={
              breakdown === 'sources'
                ? 'Visits that arrived from outside Houser, by where they came from'
                : 'Top five, the rest folded into Other'
            }
            table={seriesTable(dates, trafficSeries)}
          >
            <div className="viz-seg viz-seg--small" role="radiogroup" aria-label="Split by">
              {BREAKDOWNS.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  role="radio"
                  aria-checked={breakdown === b.id}
                  onClick={() => setBreakdown(b.id)}
                >
                  {b.label}
                </button>
              ))}
            </div>
            <TimeChart
              labels={dates}
              series={trafficSeries}
              kind="stack"
              height={220}
              title={`Page views by ${per}, split by ${breakdown}`}
            />
            {traffic.installedShare !== null ? (
              <p className="viz-note">
                {formatValue(traffic.installedShare, 'percent')} of page views came from the
                installed app.
              </p>
            ) : null}
          </Card>
          <Card title="Top pages" table={rankedTable(traffic.topPages, 'Views')}>
            <RankedBars items={traffic.topPages} />
          </Card>
          <Card title="Top countries" table={rankedTable(traffic.topCountries, 'Views')}>
            <RankedBars items={traffic.topCountries} />
          </Card>
          <Card
            title="Where visits come from"
            subtitle="Known sites (search, social, AI)"
            table={rankedTable(traffic.sourceSites, 'Visits')}
          >
            <RankedBars items={traffic.sourceSites} empty="No visits from a known site yet" />
          </Card>
          <Card
            title="Campaigns"
            subtitle="utm_source on the landing link"
            table={rankedTable(traffic.campaigns, 'Visits')}
          >
            <RankedBars items={traffic.campaigns} empty="No tagged links used yet" />
          </Card>
        </div>
      </section>

      <section aria-labelledby="m-players">
        <h2 id="m-players" className="viz-h2">
          Returning players and streaks
        </h2>
        <div className="viz-grid">
          <Card
            title="Games by how long the device has played"
            subtitle="New today vs back after days or weeks"
            table={seriesTable(dates, players.returning)}
          >
            <TimeChart
              labels={dates}
              series={players.returning}
              kind="stack"
              title="Game starts by first-play bucket"
            />
          </Card>
          <Card
            title="Finished games by streak"
            subtitle="Consecutive days played, this game included"
            table={seriesTable(dates, players.streaks)}
          >
            <TimeChart
              labels={dates}
              series={players.streaks}
              kind="stack"
              title="Finished games by streak"
            />
          </Card>
          <Card title="Streaks in this period" table={rankedTable(players.streakTotals, 'Games')}>
            <RankedBars
              items={players.streakTotals}
              empty="No streak data yet (new since MET-01)"
            />
          </Card>
        </div>
      </section>

      <section aria-labelledby="m-learning">
        <h2 id="m-learning" className="viz-h2">
          What people learn
        </h2>
        <div className="viz-grid">
          <Card
            title="Most missed subgenres"
            subtitle="Daily game and practice, by miss rate"
            table={rankedTable(learning.missed, 'Missed', 'percent')}
          >
            <RankedBars items={learning.missed} format="percent" />
          </Card>
          <Card
            title="Heard as something else"
            subtitle="The right answer, then what was picked"
            table={rankedTable(learning.confusions, 'Times')}
          >
            <RankedBars
              items={learning.confusions}
              empty="No picks recorded yet (new since MET-01)"
            />
          </Card>
          <Card
            title="Right answers by round"
            table={rankedTable(learning.byRound, 'Right', 'percent')}
          >
            <RankedBars items={learning.byRound} format="percent" />
          </Card>
          <Card
            title="Right answers by experience"
            subtitle="How long the device has been playing"
            table={rankedTable(learning.byCohort, 'Right', 'percent')}
          >
            <RankedBars
              items={learning.byCohort}
              format="percent"
              empty="Nothing yet (recorded since MET-01)"
            />
          </Card>
          <Card title="Hints" table={rankedTable(learning.hints, 'Right', 'percent')}>
            <RankedBars items={learning.hints} format="percent" />
          </Card>
          <Card title="Scores" table={rankedTable(learning.scores, 'Games')}>
            <RankedBars items={learning.scores} />
          </Card>
        </div>
      </section>

      <section aria-labelledby="m-engagement">
        <h2 id="m-engagement" className="viz-h2">
          Engagement
        </h2>
        <div className="viz-grid">
          <Card
            title={`Practice answers by ${per}`}
            table={seriesTable(dates, engagement.practice)}
          >
            <TimeChart
              labels={dates}
              series={engagement.practice}
              kind="line"
              title={`Practice answers by ${per}`}
            />
          </Card>
          <Card title="Compare pages played" table={rankedTable(engagement.compares, 'Plays')}>
            <RankedBars items={engagement.compares} />
          </Card>
          <Card
            title="Home page listening"
            subtitle={`Sound switched on ${formatValue(engagement.homeSoundOn, 'count')} times`}
            table={rankedTable(engagement.homeListens, 'Plays')}
          >
            <RankedBars items={engagement.homeListens} />
          </Card>
          <Card
            title="How results are shared"
            table={rankedTable(engagement.shareMethods, 'Shares')}
          >
            <RankedBars items={engagement.shareMethods} />
          </Card>
          <Card
            title="Page views by hour"
            subtitle="UTC"
            table={rankedTable(engagement.hours, 'Views')}
          >
            <TimeChart
              labels={engagement.hours.map((h) => h.label)}
              series={[
                { key: 'hours', label: 'Page views', values: engagement.hours.map((h) => h.value) },
              ]}
              kind="stack"
              title="Page views by hour of day"
            />
          </Card>
          <Card
            title={`Wrong-subgenre flags by ${per}`}
            table={seriesTable(dates, engagement.flags)}
          >
            <TimeChart
              labels={dates}
              series={engagement.flags}
              kind="line"
              title={`Flags by ${per}`}
            />
          </Card>
        </div>
      </section>

      <section aria-labelledby="m-bots">
        <h2 id="m-bots" className="viz-h2">
          Bots
        </h2>
        <div className="viz-grid">
          <Card
            title="Page views: people and bots"
            subtitle={
              data.filters.bots
                ? 'Bots are included in the numbers above'
                : `${formatValue(hiddenBots, 'count')} bot page views are left out above`
            }
            table={seriesTable(dates, agents.daily)}
          >
            <TimeChart
              labels={dates}
              series={agents.daily}
              kind="stack"
              title="Page views by people and bots"
            />
          </Card>
          <Card title="Why they look like bots" table={rankedTable(agents.reasons, 'Page views')}>
            <RankedBars items={agents.reasons} empty="No bots labelled yet" />
            <p className="viz-note">
              Best effort: bots that say so, automated browsers and cloud networks are caught; bots
              posing as a real phone are not, and a few VPN users count as bots.{' '}
              {agents.unlabelled > 0
                ? `${formatValue(agents.unlabelled, 'count')} page views from before the labels existed count as people. `
                : ''}
              {formatValue(agents.internal, 'count')} page views came from your own devices
              {data.filters.mine ? ' (included above).' : ' (left out above).'}
            </p>
          </Card>
        </div>
      </section>
    </>
  );
}
