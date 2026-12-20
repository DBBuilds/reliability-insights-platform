import { render, screen, within } from "@testing-library/react";
import {
  Attention,
  Delivery,
  Freshness,
  Guard,
  Incidents,
  OnCall,
  Reliability,
  Scorecard,
  Services,
  Slos,
  sloState,
  Support,
  Teams,
} from "./sections";
import { metrics, previous } from "./test-fixtures";

type Insight = (typeof metrics.insights)[number];
const insight = (id: string, level: Insight["level"], title: string): Insight => ({ id, level, title, detail: null });

const without = (field: keyof typeof metrics) => ({ ...metrics, [field]: null });
const loadFailure = (ui: React.ReactElement) => {
  render(ui);
  expect(screen.getByText("Could not load.")).toBeInTheDocument();
};

test("freshness says when data was updated, and names only the stale sources", () => {
  render(<Freshness syncs={metrics.syncs} />);
  const status = screen.getByRole("status");
  expect(screen.getByText("Data updated Oct 26, 04:00 UTC.")).toBeInTheDocument(); // the newest sync
  expect(status).toHaveTextContent("support: stale since Oct 14, 03:00 UTC");
  expect(screen.getByText("Numbers from stale sources may read low.")).toBeInTheDocument();
  expect(status.querySelectorAll(".badge")).toHaveLength(1); // a current source gets no dot: color is for action
  expect(screen.getByText(/Sources: incidents, support\./)).toBeInTheDocument(); // every source, behind the toggle
});

test("brief freshness leaves the stale sources to the verdict list", () => {
  render(<Freshness syncs={metrics.syncs} brief />);
  expect(screen.getByRole("status")).toHaveTextContent("Data updated Oct 26, 04:00 UTC.");
  expect(screen.queryByText(/support: stale/)).not.toBeInTheDocument();
});

test("freshness with every source current shows no badge and no warning", () => {
  render(<Freshness syncs={metrics.syncs!.map((s) => ({ ...s, stale: false }))} />);
  expect(document.querySelector(".badge")).toBeNull();
  expect(screen.queryByText(/may read low/)).not.toBeInTheDocument();
});

test("every metric explains itself behind a labeled toggle", () => {
  render(<Delivery m={metrics} previous={previous} />);
  expect(screen.getByLabelText("About change failure rate")).toBeInTheDocument();
  expect(
    screen.getByText(/deploys linked to at least one incident; a deploy that caused two counts once/),
  ).toBeInTheDocument();
  for (const Part of [Scorecard, Reliability, OnCall, Slos, Support]) render(<Part m={metrics} />);
  expect(screen.getAllByText(/At risk: 25% or less is left/)).toHaveLength(2); // one wording, on Summary and on SLOs
  for (const name of ["reliability", "incident trends", "on-call", "SLOs", "support"]) {
    expect(screen.getByLabelText(`About ${name}`)).toBeInTheDocument();
  }
});

test("a source that never synced says so in the freshness line", () => {
  render(<Freshness syncs={[{ stream: "pages", lastSyncedAt: null, stale: true }]} />);
  expect(screen.getByText("pages: stale, never synced")).toBeInTheDocument();
  expect(screen.getByText("No source has synced yet.")).toBeInTheDocument();
});

test("a section fed by a stale source says so in place, even when it reads as none", () => {
  const stale = (...streams: string[]) => ({
    ...metrics,
    syncs: streams.map((stream) => ({ stream, lastSyncedAt: null, stale: true })),
  });
  const marked = (ui: React.ReactElement) => {
    const { container, unmount } = render(ui);
    const text = container.querySelector(".heading .badge")?.textContent ?? null;
    unmount();
    return text;
  };
  expect(marked(<Support m={metrics} />)).toBe("Stale data: support"); // the fixture's stale source
  expect(marked(<Reliability m={metrics} />)).toBeNull(); // incidents are current
  expect(marked(<Incidents m={{ ...stale("incidents"), recentIncidents: [] }} />)).toBe("Stale data: incidents");
  const quiet = { ...stale("pages"), onCall: { ...metrics.onCall!, pages: 0 } }; // "No pages": true, or unsynced?
  expect(marked(<OnCall m={quiet} />)).toBe("Stale data: pages");
  expect(marked(<Slos m={stale("slis")} />)).toBe("Stale data: slis");
  const delivery = <Delivery m={stale("deploys", "incidents")} previous={previous} />;
  expect(marked(delivery)).toBe("Stale data: deploys, incidents");
  expect(marked(<Scorecard m={stale("pages", "support")} />)).toBe("Stale data: pages"); // support feeds no tile
});

test("the verdict counts what needs attention; stale sources lead it, with when each last synced", () => {
  render(<Attention insights={metrics.insights} syncs={metrics.syncs} />);
  expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("3 things need attention");
  const items = screen.getAllByRole("listitem");
  expect(items).toHaveLength(3); // the heading's count is the list's length
  expect(items[0]).toHaveTextContent(
    "Stale data: support No successful sync since Oct 14, 03:00 UTC, so its numbers may read low. Fix the sync",
  );
  expect(screen.queryByText("Some data is stale")).not.toBeInTheDocument(); // the API's line for the same fact
  expect(screen.getAllByText("Warning")).toHaveLength(2);
});

test("a source that never synced says so, and one thing reads as one", () => {
  render(<Attention insights={[]} syncs={[{ stream: "pages", lastSyncedAt: null, stale: true }]} />);
  expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("1 thing needs attention");
  expect(screen.getByRole("listitem")).toHaveTextContent("Stale data: pages It has never synced, so");
});

test("if the sync list failed to load, the API's stale insight still shows", () => {
  render(<Attention insights={[insight("stale-data", "CRITICAL", "Some data is stale")]} syncs={null} />);
  expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("1 thing needs attention");
  expect(screen.getByText("Some data is stale")).toBeInTheDocument();
});

test("the verdict lists the most severe first and keeps good news apart", () => {
  const insights = [
    insight("mttr-trend", "INFO", "Median time to resolve down 62%"),
    insight("noisy-alert", "WARNING", "'IndexLag' paged 75 times"),
    insight("error-budget:identity-auth", "CRITICAL", "Error budget for auth is spent"),
  ];
  render(<Attention insights={insights} syncs={[]} />);
  expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("2 things need attention"); // not the good news
  const [urgent, news] = screen.getAllByRole("list");
  expect(within(urgent as HTMLElement).getAllByRole("listitem")[0]).toHaveTextContent("Critical Error budget for auth");
  expect(within(urgent as HTMLElement).getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByRole("heading", { name: "Also worth knowing" })).toBeInTheDocument();
  expect(news).toHaveTextContent("Median time to resolve down 62%");
});

test("with nothing urgent the verdict says so, and good news still shows", () => {
  render(<Attention insights={[insight("mttr-trend", "INFO", "Median time to resolve down 62%")]} syncs={[]} />);
  expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Nothing needs attention");
  expect(screen.getAllByRole("list")).toHaveLength(1);
  expect(screen.getByText("Median time to resolve down 62%")).toBeInTheDocument();
});

test("each insight links to the tab with its evidence; one without a tab has no link", () => {
  const insights = [
    insight("off-hours-pages", "WARNING", "Most pages arrive outside working hours"),
    insight("error-budget:identity-auth", "WARNING", "Error budget for auth is nearly spent"),
    insight("mttr-trend", "WARNING", "Median time to resolve up 67%"),
    insight("cfr-spike", "WARNING", "Change failure rate more than doubled"), // its evidence is on Summary already
  ];
  render(<Attention insights={insights} syncs={[]} />);
  const hrefs = screen.getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")]);
  expect(hrefs).toEqual([
    ["Open On-call", "/?tab=on-call"],
    ["Open SLOs", "/?tab=slos"],
    ["Open Incidents", "/?tab=incidents"],
  ]);
});

test("the scorecard's tiles are the headline numbers, each one link to its tab", () => {
  render(<Scorecard m={metrics} />);
  const tile = (name: RegExp) => screen.getByRole("link", { name });
  expect(tile(/SLOs healthy/)).toHaveTextContent("SLOs healthy1 of 21 at risk");
  expect(tile(/SLOs healthy/)).toHaveAttribute("href", "/?tab=slos");
  expect(tile(/^Incidents/)).toHaveTextContent("Incidents141 openMedian time to resolve: 1.6 h");
  expect(tile(/^Incidents/).querySelector(".value + svg")).not.toBeNull(); // the trend sits under the count it plots
  expect(tile(/^Incidents/).querySelector(".badge")).toBeNull(); // an open incident is a fact, not an alarm
  expect(tile(/^Incidents/)).toHaveAttribute("href", "/?tab=incidents");
  expect(tile(/On-call pages/)).toHaveTextContent("40060% off-hours48% of marked pages actionable");
  expect(tile(/On-call pages/)).toHaveAttribute("href", "/?tab=on-call");
  expect(screen.getAllByRole("link")).toHaveLength(3);
});

test("the scorecard says what it lacks instead of showing zero", () => {
  const sparse = {
    ...metrics,
    slos: null,
    incidents: { ...metrics.incidents!, open: 0, timeToResolve: { medianMinutes: null, p90Minutes: null } },
    onCall: { ...metrics.onCall!, pages: 0, offHoursPages: 0, actionableShare: null },
  };
  render(<Scorecard m={sparse} />);
  expect(screen.getByRole("link", { name: /SLOs healthy/ })).toHaveTextContent("Could not load");
  expect(screen.getByText("None open")).toBeInTheDocument();
  expect(screen.getByText("Median time to resolve: not enough data")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /On-call pages/ })).toHaveTextContent(/^On-call pages0$/); // no shares of nothing
  render(<Scorecard m={{ ...metrics, slos: [] }} />);
  expect(screen.getByText("No SLOs")).toBeInTheDocument();
});

test("an SLO has one state, and the states of a list add up to its length", () => {
  const slo = metrics.slos![0]!; // payments-api: OK, 63% left
  const flagged = [insight(`error-budget:${slo.id}`, "WARNING", "nearly spent")];
  expect(sloState(slo, [])).toBe("HEALTHY");
  expect(sloState(slo, flagged)).toBe("AT_RISK"); // the API's threshold decides, through its insight
  expect(sloState(slo, [insight("error-budget:another-slo", "WARNING", "nearly spent")])).toBe("HEALTHY");
  expect(sloState({ ...slo, status: "BURNING" }, [])).toBe("AT_RISK");
  expect(sloState({ ...slo, status: "EXHAUSTED" }, flagged)).toBe("BREACHED");
  expect(sloState({ ...slo, status: null, budgetRemaining: null }, [])).toBe("NO_DATA");

  const slos = [
    slo,
    { ...slo, id: "a", service: "a", status: "BURNING" as const },
    { ...slo, id: "b", service: "b", status: "EXHAUSTED" as const, budgetRemaining: -0.2 },
    { ...slo, id: "c", service: "c", status: null, budgetRemaining: null },
  ];
  render(<Slos m={{ ...metrics, slos }} />);
  const takeaway = "4 SLOs: 1 breached, 1 at risk, 1 healthy, 1 no data. Least budget left: b.";
  expect(screen.getByText(takeaway)).toBeInTheDocument(); // 1 + 1 + 1 + 1 = 4
  const order = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent?.split(" ")[0]);
  expect(order).toEqual(["b", "a", "payments-api", "c"]); // most urgent first
  render(<Scorecard m={{ ...metrics, slos }} />);
  expect(screen.getByRole("link", { name: /SLOs healthy/ })).toHaveTextContent("1 of 41 breached1 at risk1 no data");
});

test("delivery tiles show the value, its 2024 DORA levels, and real changes only", () => {
  render(<Delivery m={metrics} previous={previous} />);
  expect(screen.getByText("3.5 per week")).toBeInTheDocument();
  expect(screen.getByText("2024 DORA: High or Medium")).toBeInTheDocument();
  expect(screen.getByText(/30% better than the previous period/)).toBeInTheDocument(); // lead time 1800 to 1269 min
  expect(screen.getByText(/25% better/)).toBeInTheDocument(); // deploys 0.4 to 0.5 per day
  expect(screen.getAllByText(/than the previous period/)).toHaveLength(2); // recovery +4% and CFR flat: hidden
  // A change the insight rules did not flag is not an alarm: the words say better or worse, without red or green.
  expect(document.querySelector("[class*=better], [class*=worse]")).toBeNull();
});

test("delivery with too little data says so instead of zero", () => {
  const sparse = { ...metrics.delivery!, leadTime: { value: null, levels2024: null } };
  render(<Delivery m={{ ...metrics, delivery: sparse }} previous={null} />);
  expect(screen.getByText("Not enough data")).toBeInTheDocument();
  loadFailure(<Delivery m={without("delivery")} previous={previous} />);
});

test("reliability leads with totals and the median, with charts behind it", () => {
  render(<Reliability m={metrics} />);
  expect(screen.getByText("14 incidents, 1 open. Median time to resolve: 1.6 h.")).toBeInTheDocument();
  expect(screen.getByText("By severity: SEV1 0, SEV2 5.")).toBeInTheDocument();
  expect(screen.getAllByRole("img")).toHaveLength(2);
  expect(screen.getByText("2.5")).toBeInTheDocument(); // count axis mid tick, not rounded to a misleading 3
  loadFailure(<Reliability m={without("incidents")} />);
});

test("incidents lead with what is open and expand to details", () => {
  render(<Incidents m={metrics} />);
  expect(screen.getByText("Open now: edge-proxy: partial outage.")).toBeInTheDocument();
  expect(screen.getByText(/Oct 20, 19:00 UTC, 1.5 h/)).toBeInTheDocument();
  expect(screen.getByText(/Resolved: not yet/)).toBeInTheDocument();
  expect(screen.getByText(/The 2 most recent of 14, newest first\./)).toBeInTheDocument(); // 14 is the tab's count
  render(<Incidents m={{ ...metrics, recentIncidents: [] }} />);
  expect(screen.getByText("No incidents in this window.")).toBeInTheDocument();
  loadFailure(<Incidents m={without("recentIncidents")} />);
});

test("on-call shows shares, not counts already in an insight", () => {
  render(<OnCall m={metrics} />);
  expect(screen.getByText("400 pages, 60% off-hours, 48% of marked pages actionable.")).toBeInTheDocument();
  expect(screen.getByText("NodeDiskPressure: 33%")).toBeInTheDocument();
  loadFailure(<OnCall m={without("onCall")} />);
});

test("SLOs agree with the error-budget insight, and lead with the one closest to running out", () => {
  render(<Slos m={metrics} />);
  expect(screen.getByText("2 SLOs: 1 at risk, 1 healthy. Least budget left: auth.")).toBeInTheDocument();
  expect(screen.getByText(/12% of the error budget left/)).toBeInTheDocument();
  const [auth, payments] = screen.getAllByRole("heading", { level: 3 });
  expect(auth).toHaveTextContent("auth (99.9% good over 30 days) At risk"); // status OK, but the insight warns
  expect(payments).toHaveTextContent("payments-api (99.9% good over 30 days) Healthy");
  expect(auth?.querySelector(".tone-warning")).not.toBeNull();
  expect(payments?.querySelector(".tone-none")).not.toBeNull(); // healthy is neutral, not green
  render(<Slos m={{ ...metrics, slos: [] }} />);
  expect(screen.getByText("No SLOs for this org.")).toBeInTheDocument();
  loadFailure(<Slos m={without("slos")} />);
});

const names = new Map([
  ["payments", "Payments"],
  ["search", "Search"],
]);
const rowHeads = () => screen.getAllByRole("rowheader").map((h) => h.textContent);
const cells = (rowHead: string) =>
  within(screen.getByRole("rowheader", { name: rowHead }).closest("tr") as HTMLElement)
    .getAllByRole("cell")
    .map((c) => c.textContent);

test("teams compare children, most incidents first, each a real link to that team's summary", () => {
  window.history.replaceState(null, "", "/?org=eng&tab=teams&days=90");
  const { unmount } = render(<Teams m={metrics} names={names} />);
  expect(screen.getByText("2 teams. Most incidents: Search.")).toBeInTheDocument();
  expect(rowHeads()).toEqual(["Search", "Payments"]);
  expect(screen.getByRole("columnheader", { name: "Incidents" })).toHaveAttribute("aria-sort", "descending");
  expect(screen.getByRole("link", { name: "Search" })).toHaveAttribute("href", "/?org=search&days=90"); // window kept
  expect(cells("Search")).toEqual(["5", "0", "1.4 h", "49", "4%", "120", "75%", "support"]);
  expect(screen.getByRole("columnheader", { name: "Open incidents" })).toBeInTheDocument();
  unmount();
  window.history.replaceState(null, "", "/?org=eng&tab=teams&sort=off-hours&days=90");
  render(<Teams m={metrics} names={names} />);
  expect(rowHeads()).toEqual(["Payments", "Search"]); // 30% of pages off-hours, then 75%
  window.history.replaceState(null, "", "/");
});

test("an org with no teams says so, and one with no incidents doesn't name a busiest team", () => {
  const { unmount } = render(<Teams m={{ ...metrics, children: [] }} names={names} />);
  expect(screen.getByText("No teams under this org.")).toBeInTheDocument();
  unmount();
  const quiet = metrics.children!.map((k) => ({ ...k, incidents: { ...k.incidents!, total: 0 } }));
  render(<Teams m={{ ...metrics, children: quiet }} names={names} />);
  expect(screen.getByText("2 teams. No incidents.")).toBeInTheDocument();
});

test("services break the org's numbers down, most incidents first, each with its team and SLO state", () => {
  window.history.replaceState(null, "", "/?org=eng&tab=services&days=90");
  render(<Services m={metrics} names={names} />);
  // The takeaway names what needs a look, so nobody has to scan 15 rows for the one open incident.
  expect(screen.getByText("5 services. Open incident: edge-proxy. SLO at risk: auth.")).toBeInTheDocument();
  expect(rowHeads()).toEqual(["cart", "search-api", "auth", "No service recorded", "edge-proxy", "payments-api"]);
  expect(screen.getByRole("columnheader", { name: "Incidents" })).toHaveAttribute("aria-sort", "descending");
  // Team, SLO, incidents, open, median to resolve, deploy frequency, lead time, change failure rate, recovery.
  const cart = ["checkout", "No SLO", "4", "0", "53 min", "4.4 per week", "10.1 h", "16% (3 of 19)", "59 min"];
  expect(cells("cart")).toEqual(cart);
  // The SLO state is the one the SLOs tab and the summary tile show: auth is flagged by its error-budget insight.
  expect(cells("auth").slice(0, 2)).toEqual(["identity", "At risk"]);
  expect(cells("payments-api").slice(0, 2)).toEqual(["Payments", "Healthy"]);
  expect(screen.getByRole("link", { name: "Search" })).toHaveAttribute("href", "/?org=search&days=90");
  // Incidents recorded with no service keep their own row, so the rows add up to the org's 14.
  expect(cells("No service recorded")).toEqual([
    "Several",
    "No SLO",
    "2",
    "0",
    "Not enough data",
    "No deploys",
    "Not enough data",
    "No deploys",
    "Not enough data",
  ]);
  const total = rowHeads().reduce((sum, head) => sum + Number(cells(head as string)[2]), 0);
  expect(total).toBe(metrics.incidents!.total);
  window.history.replaceState(null, "", "/");
});

test("a team's own services need no team column; no services and a failed load each say so", () => {
  const own = metrics.services!.filter((s) => s.service === "search-api");
  const { unmount } = render(<Services m={{ ...metrics, orgId: "search", services: own }} names={names} />);
  expect(screen.getByText("1 service. No open incidents, and no SLO breached or at risk.")).toBeInTheDocument();
  expect(screen.queryByRole("columnheader", { name: "Team" })).toBeNull();
  expect(cells("search-api")).toHaveLength(8);
  unmount();
  render(<Services m={{ ...metrics, services: [] }} names={names} />);
  expect(screen.getByText("No deploys or incidents in this window.")).toBeInTheDocument();
  loadFailure(<Services m={without("services")} names={names} />);
});

test("the services takeaway names every open incident and breached SLO, with or without a service", () => {
  const services = metrics.services!.map((s) => (s.service === "cart" || !s.service ? { ...s, openIncidents: 1 } : s));
  const slos = metrics.slos!.map((s) => (s.service === "payments-api" ? { ...s, status: "EXHAUSTED" as const } : s));
  render(<Services m={{ ...metrics, services, slos }} names={names} />);
  const takeaway =
    "5 services. Open incidents: cart, edge-proxy, no service recorded. SLO breached: payments-api. SLO at risk: auth.";
  expect(screen.getByText(takeaway)).toBeInTheDocument();
});

test("the delivery section says in view where its tiles lead", () => {
  render(<Delivery m={metrics} previous={previous} />);
  expect(screen.getByText("Select a tile to open Services sorted by its number, worst first.")).toBeInTheDocument();
});

test("each delivery tile links to the services behind its number, worst first", () => {
  window.history.replaceState(null, "", "/?org=eng&days=90");
  const { unmount } = render(<Delivery m={metrics} previous={previous} />);
  const hrefs = ["Deploys per service", "Lead time", "Change failure rate", "Failed deploy recovery"].map(
    (name) => screen.getByRole("link", { name }).getAttribute("href") as string,
  );
  expect(hrefs).toEqual([
    "/?org=eng&tab=services&sort=deploy-frequency&days=90",
    "/?org=eng&tab=services&sort=-lead-time&days=90",
    "/?org=eng&tab=services&sort=-change-failure-rate&days=90",
    "/?org=eng&tab=services&sort=-recovery&days=90",
  ]);
  const labels = ["Deploy frequency", "Lead time", "Change failure rate", "Failed deploy recovery"];
  unmount();
  // Each link's sort names a real column, and puts the service a leader would ask about first.
  const first = ["payments-api", "auth", "payments-api", "cart"];
  hrefs.forEach((href, i) => {
    window.history.replaceState(null, "", href);
    const view = render(<Services m={metrics} names={names} />);
    const sorted = screen.getAllByRole("columnheader").filter((h) => h.hasAttribute("aria-sort"));
    expect(sorted.map((h) => h.textContent?.replace(/\s[↑↓]$/, ""))).toEqual([labels[i]]);
    expect(rowHeads()[0]).toBe(first[i]);
    view.unmount();
  });
  window.history.replaceState(null, "", "/");
});

test("counts of one read naturally", () => {
  const one = { ...metrics, incidents: { ...metrics.incidents!, total: 1, open: 0 }, slos: metrics.slos!.slice(0, 1) };
  render(<Reliability m={one} />);
  expect(screen.getByText(/^1 incident, 0 open\./)).toBeInTheDocument();
  render(<Slos m={one} />);
  expect(screen.getByText("1 SLO: 1 healthy.")).toBeInTheDocument();
});

test("support is one line", () => {
  render(<Support m={metrics} />);
  expect(screen.getByText("117 requests. Median first response: 25 min. Resolved: 89%.")).toBeInTheDocument();
  loadFailure(<Support m={without("support")} />);
});

test("delivery sparklines skip partial edge weeks, which always understate", () => {
  const weekly = [{ ...metrics.weekly![0]!, weekStart: "2026-09-21", partial: true, deploys: 1 }, ...metrics.weekly!];
  const { container } = render(<Delivery m={{ ...metrics, weekly }} previous={previous} />);
  const points = container.querySelector(".tile polyline")?.getAttribute("points")?.split(" ") ?? [];
  expect(points).toHaveLength(metrics.weekly!.length); // the 4 complete weeks, not 5
});

test("the weekly incident chart says partial weeks are faded", () => {
  const weekly = [{ ...metrics.weekly![0]!, weekStart: "2026-09-21", partial: true }, ...metrics.weekly!];
  render(<Reliability m={{ ...metrics, weekly }} />);
  expect(screen.getByText("Incidents per week (partial weeks faded)")).toBeInTheDocument();
});

test("a section that failed to render tries again when its data changes", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const Boom = ({ ok }: { ok: boolean }) => {
    if (!ok) throw new Error("bad payload");
    return <p>Rendered</p>;
  };
  const { rerender } = render(
    <Guard title="Teams" data={1}>
      <Boom ok={false} />
    </Guard>,
  );
  expect(screen.getByRole("region", { name: "Teams" })).toHaveTextContent("Could not load.");
  rerender(
    <Guard title="Teams" data={2}>
      <Boom ok />
    </Guard>,
  );
  expect(screen.getByText("Rendered")).toBeInTheDocument();
  vi.restoreAllMocks();
});
