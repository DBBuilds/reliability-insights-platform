import { changeView, TABS, urlForView, viewFromUrl } from "./url";

const defaults = { org: "", tab: "summary" as const, sort: "", days: 30, from: "", to: "" };

test("a view round-trips through the URL, leaving defaults out", () => {
  const view = { ...defaults, org: "checkout", days: 90 };
  expect(urlForView(view)).toBe("?org=checkout&days=90");
  expect(viewFromUrl("?org=checkout&days=90")).toEqual(view);
  expect(urlForView(defaults)).toBe("");
});

test("a custom range round-trips, and wins over days", () => {
  const view = { org: "eng", tab: "summary" as const, sort: "", days: 30, from: "2026-01-01", to: "2026-03-31" };
  expect(urlForView(view)).toBe("?org=eng&from=2026-01-01&to=2026-03-31");
  expect(viewFromUrl("?org=eng&from=2026-01-01&to=2026-03-31&days=90")).toEqual({ ...view, days: 90 });
});

test("missing or unknown values fall back to the defaults", () => {
  expect(viewFromUrl("")).toEqual(defaults);
  expect(viewFromUrl("?days=45")).toEqual(defaults); // not a preset
  expect(viewFromUrl("?weeks=13&org=")).toEqual(defaults); // old links: default window
  expect(viewFromUrl("?from=2026-01-01")).toEqual(defaults); // half a range
  expect(viewFromUrl("?from=yesterday&to=today")).toEqual(defaults);
});

test("a tab round-trips; Summary is the default and stays out of the URL", () => {
  const view = { org: "eng", tab: "on-call" as const, sort: "", days: 90, from: "", to: "" };
  expect(urlForView(view)).toBe("?org=eng&tab=on-call&days=90");
  expect(viewFromUrl("?org=eng&tab=on-call&days=90")).toEqual(view);
  expect(urlForView({ ...view, tab: "summary" })).toBe("?org=eng&days=90");
  for (const tab of TABS) expect(viewFromUrl(urlForView({ ...view, tab })).tab).toBe(tab);
});

test("an unknown tab opens Summary", () => {
  expect(viewFromUrl("?tab=pagers").tab).toBe("summary");
  expect(viewFromUrl("?tab=").tab).toBe("summary");
  expect(viewFromUrl("?tab=SLOS").tab).toBe("summary"); // exact names only
});

test("a table's sort round-trips; moving to another tab drops it unless the link sets one", () => {
  const view = { org: "eng", tab: "services" as const, sort: "-lead-time", days: 90, from: "", to: "" };
  expect(urlForView(view)).toBe("?org=eng&tab=services&sort=-lead-time&days=90");
  expect(viewFromUrl("?org=eng&tab=services&sort=-lead-time&days=90")).toEqual(view);
  expect(changeView(view, { org: "search" }).sort).toBe("-lead-time");
  expect(changeView(view, { days: 30 }).sort).toBe("-lead-time");
  expect(changeView(view, { tab: "services" }).sort).toBe("-lead-time"); // the same tab
  expect(changeView(view, { tab: "teams" })).toEqual({ ...view, tab: "teams", sort: "" });
  expect(changeView(view, { tab: "teams", sort: "-pages" }).sort).toBe("-pages");
});
