// Dashboard sections. Each leads with a one-line takeaway; secondary detail sits behind it, collapsed.
// A section whose data is null failed to load and says so instead of showing zeros.
// Red and amber mark only what needs action; a healthy state gets a neutral dot.
import { Component, type ReactNode, useId } from "react";
import { Chart, DataTable, Heatmap, Sparkline, Table } from "./charts";
import { change, count, dateTime, doraLevels, minutes, number, objective, perDay, percent, shortDate } from "./format";
import type { OrgMetricsQuery } from "./gql/graphql";
import { Link, TAB_NAMES } from "./nav";
import type { Tab, View } from "./url";

export type Metrics = NonNullable<OrgMetricsQuery["orgMetrics"]>;
type Previous = OrgMetricsQuery["previous"];

const TONES: Record<string, string> = {
  CRITICAL: "critical",
  WARNING: "warning",
  INFO: "info",
  SEV1: "critical",
  SEV2: "serious",
  SEV3: "warning",
  BREACHED: "critical",
  AT_RISK: "warning",
};
const sentence = (s: string) => s[0] + s.slice(1).toLowerCase();

/** A colored dot beside a text label: color never carries meaning alone. */
export function Badge({ value, label = sentence(value) }: { value: string; label?: string }) {
  return <span className={`badge tone-${TONES[value] ?? "none"}`}>{label}</span>;
}

/** A definition behind a small toggle. Native <details>, so it works by keyboard and touch, not only hover. */
export function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="info">
      <summary aria-label={`About ${label}`}>ⓘ</summary>
      <p>{children}</p>
    </details>
  );
}

const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0]?.toLowerCase() + s.slice(1) : s);

export function Section(props: {
  title: string;
  takeaway: ReactNode;
  info?: ReactNode;
  mark?: ReactNode; // a caveat beside the title, such as stale data
  children?: ReactNode;
  open?: boolean;
}) {
  const id = useId();
  return (
    <section className="section" aria-labelledby={id}>
      <div className="heading">
        <h2 id={id}>{props.title}</h2>
        {props.info && <Info label={lowerFirst(props.title)}>{props.info}</Info>}
        {props.mark}
      </div>
      {props.children ? (
        <details open={props.open}>
          <summary>{props.takeaway}</summary>
          {props.children}
        </details>
      ) : (
        <p>{props.takeaway}</p>
      )}
    </section>
  );
}

const failed = (title: string) => <Section title={title} takeaway="Could not load." />;

/** A marker for a section fed by a stale source, so its numbers (or its "none") are never read as current. */
function staleMark(m: Metrics, ...streams: string[]) {
  const stale = (m.syncs ?? []).filter((s) => s.stale && streams.includes(s.stream ?? "")).map((s) => s.stream);
  return stale.length ? <Badge value="CRITICAL" label={`Stale data: ${stale.join(", ")}`} /> : null;
}

/** Catches a render error in one section, so the rest of the page still shows. Tries again when the data changes. */
export class Guard extends Component<{ title: string; data: unknown; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidUpdate(prev: { data: unknown }) {
    if (this.state.failed && prev.data !== this.props.data) this.setState({ failed: false });
  }
  render() {
    return this.state.failed ? failed(this.props.title) : this.props.children;
  }
}
const week = (w: { weekStart: string | null; partial: boolean | null }) =>
  w.weekStart ? `${shortDate(w.weekStart)}${w.partial ? " (partial)" : ""}` : "";

/** `brief` leaves the stale sources out, for a screen that lists them elsewhere (Summary's verdict). */
export function Freshness({ syncs, brief }: { syncs: Metrics["syncs"]; brief?: boolean }) {
  if (!syncs) return <p>Sync status could not load.</p>;
  const stale = syncs.filter((s) => s.stale);
  const newest = syncs
    .map((s) => s.lastSyncedAt)
    .reduce<string | null>((a, b) => (b && (!a || Date.parse(b) > Date.parse(a)) ? b : a), null);
  return (
    <div role="status">
      <div className="heading">
        <p>{newest ? `Data updated ${dateTime(newest)}.` : "No source has synced yet."}</p>
        <Info label="data sources">
          Sources: {syncs.map((s) => s.stream).join(", ")}. Each records its last successful sync; one with none in
          26 hours is marked stale.
        </Info>
      </div>
      {stale.length > 0 && !brief && (
        <p className="stale">
          {stale.map((s) => (
            <Badge
              key={s.stream}
              value="CRITICAL"
              label={`${s.stream}: stale${s.lastSyncedAt ? ` since ${dateTime(s.lastSyncedAt)}` : ", never synced"}`}
            />
          ))}
          <span>Numbers from stale sources may read low.</span>
        </p>
      )}
    </div>
  );
}

/** The tab holding each insight's evidence, by the id before any ":". An insight not listed gets no link. */
const INSIGHT_TABS: Record<string, Tab> = {
  "mttr-trend": "incidents",
  "noisy-alert": "on-call",
  "off-hours-pages": "on-call",
  "error-budget": "slos",
};
const URGENCY = ["CRITICAL", "WARNING", "INFO"];

function InsightList({ insights }: { insights: Metrics["insights"] }) {
  if (insights.length === 0) return null;
  return (
    <ul className="insights">
      {insights.map((i) => {
        const tab = INSIGHT_TABS[i.id.split(":")[0] as string];
        return (
          <li key={i.id}>
            <Badge value={i.level} /> <strong>{i.title}</strong>{" "}
            <span className="detail">
              {i.detail && <span className="muted">{i.detail} </span>}
              {tab && <Link to={{ tab }}>Open {TAB_NAMES[tab]}</Link>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** The page's verdict: how many things need action, then each, most severe first. Good news is listed
after, apart. Stale sources lead, each with when it last synced. */
export function Attention({ insights, syncs }: { insights: Metrics["insights"]; syncs: Metrics["syncs"] }) {
  const id = useId();
  const stale = (syncs ?? [])
    .filter((s) => s.stale)
    .map((s) => {
      const since = s.lastSyncedAt ? `No successful sync since ${dateTime(s.lastSyncedAt)}` : "It has never synced";
      return {
        id: `stale:${s.stream}`,
        level: "CRITICAL" as const,
        title: `Stale data: ${s.stream}`,
        detail: `${since}, so its numbers may read low. Fix the sync before relying on them.`,
      };
    });
  // The API's own stale insight says less than the rows above; it shows only if the sync list failed to load.
  const shown = [...stale, ...insights.filter((i) => !(syncs && i.id === "stale-data"))];
  const urgent = shown
    .filter((i) => i.level !== "INFO")
    .sort((a, b) => URGENCY.indexOf(a.level) - URGENCY.indexOf(b.level));
  const news = shown.filter((i) => i.level === "INFO");
  return (
    <section className="section" aria-labelledby={id}>
      <h2 id={id}>
        {urgent.length
          ? `${count(urgent.length, "thing")} ${urgent.length === 1 ? "needs" : "need"} attention`
          : "Nothing needs attention"}
      </h2>
      <InsightList insights={urgent} />
      {news.length > 0 && (
        <>
          <h3>Also worth knowing</h3>
          <InsightList insights={news} />
        </>
      )}
    </section>
  );
}

type Slo = NonNullable<Metrics["slos"]>[number];
const SLO_STATES = ["BREACHED", "AT_RISK", "HEALTHY", "NO_DATA"] as const; // most urgent first
export type SloState = (typeof SLO_STATES)[number];
const SLO_LABELS: Record<SloState, string> = {
  BREACHED: "Breached",
  AT_RISK: "At risk",
  HEALTHY: "Healthy",
  NO_DATA: "No data",
};

// One wording of the rule, for every place that explains it.
const SLO_RULE =
  "Healthy: more than 25% of the error budget is left and the last 3 days burned slower than the window allows. At risk: 25% or less is left, or the last 3 days burned at a rate that would spend it (burn rate 1 or more). Breached: the budget is spent. Every team is held to the same rule.";

/** One state per SLO, shared by the summary tile, the SLOs tab, and each badge, so they can't disagree.
At risk means the API raised its error-budget insight (its threshold, not a copy of it here) or the
3-day burn rate would spend the budget. */
export function sloState(slo: Slo, insights: Metrics["insights"]): SloState {
  if (slo.status == null) return "NO_DATA";
  if (slo.status === "EXHAUSTED") return "BREACHED";
  const flagged = insights.some((i) => i.id === `error-budget:${slo.id}`);
  return slo.status === "BURNING" || flagged ? "AT_RISK" : "HEALTHY";
}

/** "1 at risk, 4 healthy": every SLO counted once, most urgent first, empty states left out. */
function sloCounts(slos: Slo[], insights: Metrics["insights"]) {
  const states = slos.map((s) => sloState(s, insights));
  return SLO_STATES.map((state) => ({ state, n: states.filter((s) => s === state).length })).filter((c) => c.n > 0);
}

/** A stat that is one link to the tab behind it. */
function LinkTile(props: {
  to: Partial<View>;
  label: string;
  value: string;
  trend?: (number | null)[];
  children?: ReactNode;
}) {
  return (
    <Link to={props.to} className="tile link-tile">
      <span className="label">{props.label}</span>
      <span className="value">{props.value}</span>
      {props.trend && <Sparkline values={props.trend} />}
      {props.children}
    </Link>
  );
}

/** The headline reliability numbers. Each tile opens the tab with its detail. */
export function Scorecard({ m }: { m: Metrics }) {
  const id = useId();
  const { slos, incidents: i, onCall: o } = m;
  const counts = sloCounts(slos ?? [], m.insights);
  const healthy = counts.find((c) => c.state === "HEALTHY")?.n ?? 0;
  const unknown = "Could not load";
  return (
    <section className="section" aria-labelledby={id}>
      <div className="heading">
        <h2 id={id}>Reliability</h2>
        <Info label="reliability">
          Each tile opens the tab with its detail. {SLO_RULE} Incidents and pages are totals for the window; an open
          incident is counted, and left out of the median until it resolves.
        </Info>
        {staleMark(m, "slis", "incidents", "pages")}
      </div>
      <div className="tiles">
        <LinkTile
          to={{ tab: "slos" }}
          label="SLOs healthy"
          value={!slos ? unknown : slos.length ? `${healthy} of ${slos.length}` : "No SLOs"}
        >
          {counts
            .filter((c) => c.state !== "HEALTHY")
            .map((c) => (
              <Badge key={c.state} value={c.state} label={`${c.n} ${SLO_LABELS[c.state].toLowerCase()}`} />
            ))}
        </LinkTile>
        <LinkTile
          to={{ tab: "incidents" }}
          label="Incidents"
          value={i ? number(i.total) : unknown}
          trend={i ? (m.weekly ?? []).filter((w) => !w.partial).map((w) => w.incidents) : undefined}
        >
          {i && (i.open ? <span>{i.open} open</span> : <span className="muted">None open</span>)}
          {i && (
            <span className="muted">Median time to resolve: {lowerFirst(minutes(i.timeToResolve?.medianMinutes))}</span>
          )}
        </LinkTile>
        <LinkTile to={{ tab: "on-call" }} label="On-call pages" value={o ? number(o.pages) : unknown}>
          {o && o.pages > 0 && <span className="muted">{percent(o.offHoursPages / o.pages)} off-hours</span>}
          {o?.actionableShare != null && (
            <span className="muted">{percent(o.actionableShare)} of marked pages actionable</span>
          )}
        </LinkTile>
      </div>
    </section>
  );
}

function Tile(props: {
  label: string;
  value: string;
  levels?: readonly string[] | null;
  delta: ReturnType<typeof change>;
  trend?: (number | null)[];
  about: ReactNode;
}) {
  const level = doraLevels(props.levels);
  return (
    <div className="tile">
      <div className="heading">
        <span className="muted">{props.label}</span>
        <Info label={props.label.toLowerCase()}>{props.about}</Info>
      </div>
      <span className="value">{props.value}</span>
      {level && <span>{level}</span>}
      {props.delta && (
        <span>
          <span aria-hidden="true">{props.delta.up ? "▲" : "▼"}</span>{" "}
          {props.delta.pct}% {props.delta.better ? "better" : "worse"} than the previous period
        </span>
      )}
      {props.trend && <Sparkline values={props.trend} />}
    </div>
  );
}

export function Delivery({ m, previous }: { m: Metrics; previous: Previous }) {
  const d = m.delivery;
  if (!d) return failed("Delivery (DORA)");
  const p = previous?.delivery;
  const weeks = m.weekly ?? [];
  const complete = weeks.filter((w) => !w.partial); // partial edge weeks always understate
  return (
    <section className="section" aria-label="Delivery (DORA)">
      <div className="heading">
        <h2>Delivery (DORA)</h2>
        <Info label="DORA levels">
          Levels are the 2024 DORA report's survey clusters, not targets. A value between published ranges has no level.
          A change against the previous period shows at 10% or more.
        </Info>
        {staleMark(m, "deploys", "incidents")}
      </div>
      <div className="tiles">
        <Tile
          label="Deploys per service"
          about="Deploys per day for the median service, among services that deployed in the window. Per service, because DORA levels describe one service. Source: deploy records."
          value={perDay(d.deployFrequency?.value)}
          levels={d.deployFrequency?.levels2024}
          delta={change(d.deployFrequency?.value, p?.deployFrequency?.value, false)}
          trend={complete.map((w) => w.deploys)}
        />
        <Tile
          label="Lead time"
          about="Median time from commit to production deploy, for deploys with a commit time. Source: deploy records."
          value={minutes(d.leadTime?.value)}
          levels={d.leadTime?.levels2024}
          delta={change(d.leadTime?.value, p?.leadTime?.value, true)}
          trend={complete.map((w) => w.leadTime?.medianMinutes ?? null)}
        />
        <Tile
          label="Change failure rate"
          about="Share of deploys linked to at least one incident; a deploy that caused two counts once, and incidents no deploy caused don't count. Source: deploy and incident records."
          value={percent(d.changeFailureRate)}
          delta={change(d.changeFailureRate, p?.changeFailureRate, true)}
          trend={complete.map((w) => w.changeFailureRate)}
        />
        <Tile
          label="Recovery from a failed deploy"
          about="Median time from impact start to resolution, for incidents a deploy caused (DORA: failed deployment recovery time). Source: incident records."
          value={minutes(d.recoveryTime?.value)}
          levels={d.recoveryTime?.levels2024}
          delta={change(d.recoveryTime?.value, p?.recoveryTime?.value, true)}
        />
      </div>
      <DataTable
        summary="Weekly numbers"
        head={["Week", "Deploys", "Change failure rate", "Lead time"]}
        rows={weeks.map((w) => [week(w), w.deploys, percent(w.changeFailureRate), minutes(w.leadTime?.medianMinutes)])}
      />
    </section>
  );
}

export function Reliability({ m }: { m: Metrics }) {
  const i = m.incidents;
  if (!i) return failed("Incident trends");
  const weeks = m.weekly ?? [];
  const severities = i.bySeverity.map((s) => `${s.severity} ${s.count}`).join(", ");
  return (
    <Section
      open
      title="Incident trends"
      mark={staleMark(m, "incidents")}
      info="Time to detect: impact start to the first alert or report. Time to resolve: impact start to the end of impact; open incidents are counted, not included. Medians, so one long incident can't dominate; under 3 samples shows as not enough data. Source: incident records."
      takeaway={`${count(i.total, "incident")}, ${i.open} open. Median time to resolve: ${minutes(i.timeToResolve?.medianMinutes)}.`}
    >
      <p>By severity: {severities}.</p>
      <div className="charts">
        <Chart
          title="Median time to detect and resolve, per week"
          x={weeks.map(week)}
          series={[
            {
              name: "Resolve",
              values: weeks.map((w) => w.timeToResolve?.medianMinutes ?? null),
              color: "var(--series-1)",
            },
            {
              name: "Detect",
              values: weeks.map((w) => w.timeToDetect?.medianMinutes ?? null),
              color: "var(--series-2)",
            },
          ]}
          band={{
            name: "Resolve, median to p90",
            low: weeks.map((w) => w.timeToResolve?.medianMinutes ?? null),
            high: weeks.map((w) => w.timeToResolve?.p90Minutes ?? null),
          }}
          format={minutes}
          tickUnit={60}
        />
        <Chart
          title={weeks.some((w) => w.partial) ? "Incidents per week (partial weeks faded)" : "Incidents per week"}
          faded={weeks.map((w) => Boolean(w.partial))}
          kind="columns"
          x={weeks.map(week)}
          series={[{ name: "Incidents", values: weeks.map((w) => w.incidents), color: "var(--series-1)" }]}
          format={(v) => (Number.isInteger(v) ? String(v) : v.toFixed(1))}
        />
      </div>
    </Section>
  );
}

export function Incidents({ m }: { m: Metrics }) {
  const list = m.recentIncidents;
  if (!list) return failed("Incidents");
  const mark = staleMark(m, "incidents");
  if (list.length === 0) return <Section title="Incidents" mark={mark} takeaway="No incidents in this window." />;
  const open = list.filter((i) => !i.resolvedAt);
  const total = m.incidents?.total ?? list.length; // the tab's count; the list is capped
  const duration = (i: (typeof list)[number]) =>
    i.startedAt && i.resolvedAt ? (Date.parse(i.resolvedAt) - Date.parse(i.startedAt)) / 60_000 : null;
  const longest = Math.max(1, ...list.map((i) => duration(i) ?? 0));
  const name = (i: (typeof list)[number]) => i.title ?? i.service ?? i.id ?? "Incident";
  const takeaway = open[0]
    ? `Open now: ${name(open[0])}.`
    : `None open. Latest: ${name(list[0] as (typeof list)[number])}.`;
  return (
    <Section open title="Incidents" mark={mark} takeaway={takeaway}>
      <p className="muted">
        The {list.length} most recent{total > list.length ? ` of ${number(total)}` : ""}, newest first. Bars compare how
        long each took.
      </p>
      <ul className="incidents">
        {list.map((i) => (
          <li key={i.id}>
            <details>
              <summary>
                {i.severity && <Badge value={i.severity} label={i.severity} />} {name(i)}
                <span className="muted">
                  {" "}
                  {i.startedAt && dateTime(i.startedAt)}, {i.resolvedAt ? minutes(duration(i)) : "open"}
                </span>
                {duration(i) != null && (
                  <span
                    className="bar"
                    style={{ display: "block", width: `${((duration(i) as number) / longest) * 100}%` }}
                  />
                )}
              </summary>
              <p>
                Service: {i.service ?? "unknown"}. Detected: {i.detectedAt ? dateTime(i.detectedAt) : "unknown"}.
                Resolved: {i.resolvedAt ? dateTime(i.resolvedAt) : "not yet"}.
              </p>
            </details>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function OnCall({ m }: { m: Metrics }) {
  const o = m.onCall;
  if (!o) return failed("On-call");
  const mark = staleMark(m, "pages");
  if (o.pages === 0) return <Section title="On-call" mark={mark} takeaway="No pages in this window." />;
  return (
    <Section
      open
      title="On-call"
      mark={mark}
      info="Off-hours: weekends, and before 09:00 or after 18:00 in the responder's local time. Actionable: share of pages marked actionable, among pages a responder marked at all. Source: paging records."
      takeaway={`${count(o.pages, "page")}, ${percent(o.offHoursPages / o.pages)} off-hours, ${percent(o.actionableShare)} of marked pages actionable.`}
    >
      <div className="charts">
        {o.byHour && (
          <Heatmap cells={o.byHour.map((c) => ({ weekday: c.weekday ?? 0, hour: c.hour ?? 0, pages: c.pages ?? 0 }))} />
        )}
        <div>
          <h3>Noisiest alerts, share of all pages</h3>
          <ol>
            {o.noisiestAlerts.map((a) => (
              <li key={a.alertName}>
                {a.alertName}: {percent(a.pages / o.pages)}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Section>
  );
}

export function Slos({ m }: { m: Metrics }) {
  const slos = m.slos;
  if (!slos) return failed("SLOs");
  if (slos.length === 0) return <Section title="SLOs" takeaway="No SLOs for this org." />;
  const state = (s: Slo) => sloState(s, m.insights);
  const left = (s: Slo) => s.budgetRemaining ?? 1; // no data sorts last
  const ranked = [...slos].sort(
    (a, b) =>
      SLO_STATES.indexOf(state(a)) - SLO_STATES.indexOf(state(b)) || left(a) - left(b),
  );
  const least = [...slos].sort((a, b) => left(a) - left(b))[0];
  const counts = sloCounts(slos, m.insights).map((c) => `${c.n} ${SLO_LABELS[c.state].toLowerCase()}`);
  return (
    <Section
      open
      title="SLOs"
      mark={staleMark(m, "slis")}
      info={`Error budget: the bad events the objective allows over the SLO's window. ${SLO_RULE} Source: daily good and total event counts.`}
      takeaway={`${count(slos.length, "SLO")}: ${counts.join(", ")}.${slos.length > 1 ? ` Least budget left: ${least?.service}.` : ""}`}
    >
      <div className="charts">
        {ranked.map((s) => {
          const left = s.budgetRemaining;
          return (
            <div key={s.id}>
              <h3>
                {s.service}{" "}
                <span className="muted">
                  ({objective(s.objective)} good over {s.windowDays} days)
                </span>{" "}
                <Badge value={state(s)} label={SLO_LABELS[state(s)]} />
              </h3>
              <p>
                {left == null ? "No data" : `${percent(left)} of the error budget left`}. Burn rate:{" "}
                {s.burnRate1d ?? "no data"} today, {s.burnRate3d ?? "no data"} over 3 days (1 spends the budget
                exactly).
              </p>
              <div className={`meter tone-${TONES[state(s)] ?? "none"}`} aria-hidden="true">
                <div style={{ width: `${Math.max(0, left ?? 0) * 100}%` }} />
              </div>
              <Chart
                title="Budget left by day"
                x={(s.daily ?? []).map((d) => (d.day ? shortDate(d.day) : ""))}
                series={[
                  {
                    name: "Budget left",
                    values: (s.daily ?? []).map((d) => d.budgetRemaining),
                    color: "var(--series-1)",
                  },
                ]}
                format={percent}
                height={120}
                endLabel={false}
              />
            </div>
          );
        })}
      </div>
    </Section>
  );
}

export function Teams({ m, names }: { m: Metrics; names: Map<string, string> }) {
  const kids = m.children;
  if (!kids) return failed("Teams");
  if (kids.length === 0) return <Section title="Teams" takeaway="No teams under this org." />;
  const busiest = [...kids].sort((a, b) => (b.incidents?.total ?? 0) - (a.incidents?.total ?? 0))[0];
  return (
    <Section
      open
      title="Teams"
      takeaway={`${count(kids.length, "team")}. Most incidents: ${names.get(busiest?.orgId ?? "") ?? busiest?.orgId}.`}
    >
      <p className="muted">Select a team to open its summary.</p>
      <Table
        head={[
          "Team",
          "Incidents",
          "Open",
          "Median to resolve",
          "Deploys",
          "Change failure rate",
          "Pages",
          "Off-hours",
          "Stale data",
        ]}
        rows={kids.map((k) => [
          <Link key={k.orgId} to={{ org: k.orgId, tab: "summary" }}>
            {names.get(k.orgId) ?? k.orgId}
          </Link>,
          k.incidents?.total ?? "Could not load",
          k.incidents?.open ?? "",
          minutes(k.incidents?.timeToResolve?.medianMinutes),
          k.delivery?.deploys ?? "Could not load",
          percent(k.delivery?.changeFailureRate),
          k.onCall?.pages ?? "Could not load",
          k.onCall?.pages ? percent(k.onCall.offHoursPages / k.onCall.pages) : "",
          k.staleSources.join(", ") || "None",
        ])}
      />
    </Section>
  );
}

export function Support({ m }: { m: Metrics }) {
  const s = m.support;
  if (!s) return failed("Support");
  return (
    <Section
      title="Support"
      mark={staleMark(m, "support")}
      info="First response: opened to the first human reply; bots are excluded. Resolved: share of requests closed. Source: support requests."
      takeaway={`${count(s.requests, "request")}. Median first response: ${minutes(s.firstResponse?.medianMinutes)}. Resolved: ${percent(s.resolutionRate)}.`}
    />
  );
}
