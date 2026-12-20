import { PRESETS } from "./window";

/** The dashboard's tabs, in order. This one list drives the tab bar, URL parsing, and the fallback. */
export const TABS = ["summary", "incidents", "on-call", "slos", "services", "teams"] as const;
export type Tab = (typeof TABS)[number];

/** A preset (`days`) or, when both are set, a custom range of inclusive dates (`from`, `to`).
`sort` orders the tab's table: a column's key, with "-" in front for high to low; "" is the table's own order. */
export type View = { org: string; tab: Tab; sort: string; days: number; from: string; to: string };
const DEFAULT_DAYS = PRESETS[0] as number;
const date = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");

/** The view from a query string like "?org=checkout&tab=services&sort=-lead-time&days=90" or
"?from=2026-01-01&to=2026-03-31".
Unknown or incomplete values fall back to the defaults. */
export function viewFromUrl(search: string): View {
  const params = new URLSearchParams(search);
  const days = Number(params.get("days"));
  const [from, to] = [date(params.get("from")), date(params.get("to"))];
  return {
    org: params.get("org") ?? "",
    tab: TABS.find((t) => t === params.get("tab")) ?? TABS[0],
    sort: params.get("sort") ?? "",
    days: PRESETS.includes(days) ? days : DEFAULT_DAYS,
    ...(from && to ? { from, to } : { from: "", to: "" }),
  };
}

/** The query string for a view, leaving defaults out so a plain link stays plain. */
export function urlForView({ org, tab, sort, days, from, to }: View): string {
  const params = new URLSearchParams();
  if (org) params.set("org", org);
  if (tab !== TABS[0]) params.set("tab", tab);
  if (sort) params.set("sort", sort);
  if (from && to) {
    params.set("from", from);
    params.set("to", to);
  } else if (days !== DEFAULT_DAYS) params.set("days", String(days));
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** The view after a change. A sort belongs to one tab's table, so moving to another tab drops it unless the
change sets one. */
export function changeView(view: View, change: Partial<View>): View {
  const leavesTab = change.tab !== undefined && change.tab !== view.tab;
  return { ...view, ...(leavesTab ? { sort: "" } : {}), ...change };
}
