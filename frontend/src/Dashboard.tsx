import { useQuery } from "@apollo/client/react";
import { type ReactNode, useEffect, useRef } from "react";
import type { OrgMetricsQuery } from "./gql/graphql";
import { Link, TAB_NAMES } from "./nav";
import { ORG_METRICS } from "./queries";
import {
  Attention,
  Delivery,
  Freshness,
  Guard,
  Incidents,
  type Metrics,
  OnCall,
  Reliability,
  Scorecard,
  Services,
  Slos,
  Support,
  Teams,
} from "./sections";
import { type Tab, TABS } from "./url";

type Props = {
  orgId: string;
  start: string;
  end: string;
  previousStart: string;
  names: Map<string, string>;
  tab: Tab;
  filters?: ReactNode; // the org and window controls, shown in the bar above the tabs
};
/** The filters and the tabs. In a wide enough window it stays in view while the page scrolls (styles.css). */
export function Bar({ filters, tab }: { filters?: ReactNode; tab: Tab }) {
  const bar = useRef<HTMLDivElement>(null);
  // Publish the bar's height, so keyboard focus and in-page scrolling stop below it, never under it.
  useEffect(() => {
    const el = bar.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() =>
      document.documentElement.style.setProperty("--bar-height", `${el.offsetHeight}px`),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="topbar" ref={bar}>
      {filters && <div className="filters">{filters}</div>}
      <nav className="tabs" aria-label="Views">
        {TABS.map((t) => (
          <Link key={t} to={{ tab: t }} current={t === tab}>
            {TAB_NAMES[t]}
          </Link>
        ))}
      </nav>
    </div>
  );
}

type ViewProps = { m: Metrics; previous: OrgMetricsQuery["previous"]; names: Map<string, string> };

/** What each tab shows. Summary is the scorecard: the verdict, then headline numbers, each linking to its detail. */
const VIEWS: Record<Tab, (p: ViewProps) => ReactNode> = {
  summary: ({ m, previous }) => (
    <>
      <Guard title="Needs attention" data={m}>
        <Attention insights={m.insights} syncs={m.syncs} />
      </Guard>
      <Guard title="Reliability" data={m}>
        <Scorecard m={m} />
      </Guard>
      <Guard title="Delivery (DORA)" data={m}>
        <Delivery m={m} previous={previous} />
      </Guard>
      <Guard title="Support" data={m}>
        <Support m={m} />
      </Guard>
    </>
  ),
  incidents: ({ m }) => (
    <>
      <Guard title="Incident trends" data={m}>
        <Reliability m={m} />
      </Guard>
      <Guard title="Incidents" data={m}>
        <Incidents m={m} />
      </Guard>
    </>
  ),
  "on-call": ({ m }) => (
    <Guard title="On-call" data={m}>
      <OnCall m={m} />
    </Guard>
  ),
  slos: ({ m }) => (
    <Guard title="SLOs" data={m}>
      <Slos m={m} />
    </Guard>
  ),
  services: ({ m, names }) => (
    <Guard title="Services" data={m}>
      <Services m={m} names={names} />
    </Guard>
  ),
  teams: ({ m, names }) => (
    <Guard title="Teams" data={m}>
      <Teams m={m} names={names} />
    </Guard>
  ),
};

export function Dashboard({ orgId, start, end, previousStart, names, tab, filters }: Props) {
  const { data, previousData, loading, error } = useQuery(ORG_METRICS, {
    variables: { orgId, start, end, previousStart },
  });
  // While a new org or window loads, keep the last render, dimmed, instead of flashing.
  const shown = data ?? previousData;
  const m = shown?.orgMetrics;
  const View = VIEWS[tab];
  return (
    <>
      <Bar filters={filters} tab={tab} />
      {!shown ? (
        loading ? (
          <p>Loading…</p>
        ) : (
          <p role="alert">Could not load metrics: {error?.message}</p>
        )
      ) : !m ? (
        <p role="alert">{error ? `Could not load metrics: ${error.message}` : "Unknown org."}</p>
      ) : (
        <div className={loading ? "refreshing" : undefined} aria-busy={loading}>
          <Guard title="Data sources" data={m}>
            <Freshness syncs={m.syncs} brief={tab === "summary"} />
          </Guard>
          <View m={m} previous={shown.previous} names={names} />
        </div>
      )}
    </>
  );
}
