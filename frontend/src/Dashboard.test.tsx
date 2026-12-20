import { InMemoryCache } from "@apollo/client";
import { MockedProvider } from "@apollo/client/testing/react";
import { render, screen, within } from "@testing-library/react";
import axe from "axe-core";
import { cacheOptions, defaultOptions } from "./apollo";
import { Dashboard } from "./Dashboard";
import { ORG_METRICS } from "./queries";
import { metrics, previous, variables } from "./test-fixtures";
import { type Tab, TABS } from "./url";

function renderWith(data: unknown, tab: Tab = "summary", errors?: { message: string; path: string[] }[]) {
  return render(
    <MockedProvider
      defaultOptions={defaultOptions}
      mocks={[{ request: { query: ORG_METRICS, variables }, result: { data, errors } }]}
    >
      <Dashboard {...variables} names={new Map([["search", "Search"]])} tab={tab} filters={<label>Org</label>} />
    </MockedProvider>,
  );
}

// One tab at a time, from one query. Summary is the scorecard; detail lives in the other tabs.
test.each<[Tab, string[]]>([
  ["summary", ["3 things need attention", "Reliability", "Delivery (DORA)", "Support"]],
  ["incidents", ["Incident trends", "Incidents"]],
  ["on-call", ["On-call"]],
  ["slos", ["SLOs"]],
  ["services", ["Services"]],
  ["teams", ["Teams"]],
])("the %s tab shows its sections under the freshness line", async (tab, names) => {
  renderWith({ orgMetrics: metrics, previous }, tab);
  const freshness = await screen.findByRole("status");
  expect(freshness).toHaveTextContent("Data updated Oct 26, 04:00 UTC.");
  // The stale source is told once per screen: in Summary's verdict, or in the freshness line elsewhere.
  const inVerdict = screen.queryByText(/No successful sync since Oct 14/) !== null;
  const inLine = screen.queryByText(/support: stale since Oct 14/) !== null;
  expect([inVerdict, inLine]).toEqual(tab === "summary" ? [true, false] : [false, true]);
  expect(screen.getAllByRole("region")).toHaveLength(names.length);
  for (const name of names) expect(screen.getByRole("region", { name })).toBeInTheDocument();
});

test("every tab is covered by the test above", () => {
  expect([...TABS]).toEqual(["summary", "incidents", "on-call", "slos", "services", "teams"]);
});

test("tabs are links, and the current one is marked", async () => {
  renderWith({ orgMetrics: metrics, previous }, "incidents");
  await screen.findByRole("status");
  const tabs = within(screen.getByRole("navigation", { name: "Views" })).getAllByRole("link");
  // No counts on the tabs: each tab leads with its own total, and a number shows once per screen.
  expect(tabs.map((t) => t.textContent)).toEqual(["Summary", "Incidents", "On-call", "SLOs", "Services", "Teams"]);
  const hrefs = ["/", "/?tab=incidents", "/?tab=on-call", "/?tab=slos", "/?tab=services", "/?tab=teams"];
  expect(tabs.map((t) => t.getAttribute("href"))).toEqual(hrefs);
  expect(tabs.filter((t) => t.getAttribute("aria-current")).map((t) => t.textContent)).toEqual(["Incidents"]);
});

test("an org with no teams says so on the Teams tab", async () => {
  renderWith({ orgMetrics: { ...metrics, children: [] }, previous }, "teams");
  expect(await screen.findByText("No teams under this org.")).toBeInTheDocument();
});

test("the filters and tabs show while the first load is in flight", () => {
  renderWith({ orgMetrics: metrics, previous });
  expect(screen.getByText("Loading…")).toBeInTheDocument();
  expect(screen.getByText("Org")).toBeInTheDocument();
  expect(within(screen.getByRole("navigation", { name: "Views" })).getAllByRole("link")).toHaveLength(TABS.length);
});

test.each([...TABS])("the %s tab has no accessibility violations axe can find without a layout engine", async (tab) => {
  const { container } = renderWith({ orgMetrics: metrics, previous }, tab);
  await screen.findByRole("status");
  const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
});

test("a panel that failed to load says so instead of showing zero", async () => {
  renderWith({ orgMetrics: { ...metrics, delivery: null }, previous }, "summary", [
    { message: "boom", path: ["orgMetrics", "delivery"] },
  ]);
  expect(await screen.findByText("Median time to resolve: 1.6 h")).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Delivery (DORA)" })).toHaveTextContent("Could not load.");
});

test("an insight id two orgs share never shows one org's insight on the other", async () => {
  // The API returns __typename, so Apollo would store {Insight, id} as one shared entity across orgs.
  const report = (orgId: string, title: string) => ({
    request: { query: ORG_METRICS, variables: { ...variables, orgId } },
    result: {
      data: {
        orgMetrics: {
          ...metrics,
          orgId,
          insights: [{ __typename: "Insight", id: "noisy-alert", level: "WARNING", title, detail: null }],
        },
        previous,
      },
    },
  });
  const view = (orgId: string) => (
    <MockedProvider
      cache={new InMemoryCache(cacheOptions)}
      defaultOptions={defaultOptions}
      mocks={[report("platform", "Platform alert"), report("search", "Search alert")]}
    >
      <Dashboard {...variables} orgId={orgId} names={new Map()} tab="summary" />
    </MockedProvider>
  );
  const { rerender } = render(view("platform"));
  expect(await screen.findByText("Platform alert")).toBeInTheDocument();
  rerender(view("search"));
  expect(await screen.findByText("Search alert")).toBeInTheDocument();
  rerender(view("platform")); // served from the cache
  expect(await screen.findByText("Platform alert")).toBeInTheDocument();
});

test("unknown org renders a message, not a crash", async () => {
  renderWith({ orgMetrics: null, previous: null });
  expect(await screen.findByRole("alert")).toHaveTextContent("Unknown org.");
});

test("a section that fails to render says so, and the rest of the page still shows", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {}); // React reports the caught error
  const broken = { ...metrics, incidents: { ...metrics.incidents, bySeverity: null } };
  renderWith({ orgMetrics: broken, previous }, "incidents");
  expect(await screen.findByRole("region", { name: "Incident trends" })).toHaveTextContent("Could not load.");
  expect(screen.getByRole("region", { name: "Incidents" })).toHaveTextContent("Open now: edge-proxy");
  vi.restoreAllMocks();
});
