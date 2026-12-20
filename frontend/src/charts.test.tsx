import { fireEvent, render, screen, within } from "@testing-library/react";
import { Chart, type Column, Heatmap, SortTable, sortRows, Sparkline } from "./charts";

const chart = (
  <Chart
    title="Median time to resolve"
    x={["Oct 5", "Oct 12", "Oct 19"]}
    series={[
      { name: "Resolve", values: [90, null, 120], color: "red" },
      { name: "Detect", values: [9, 8, 7], color: "blue" },
    ]}
    format={(v) => `${v} min`}
  />
);

test("a line chart reads out every series by keyboard, starting at the latest point", () => {
  render(chart);
  const plot = screen.getByRole("img", { name: /Median time to resolve/ });
  fireEvent.focus(plot);
  expect(document.querySelector(".readout")).toHaveTextContent("Oct 19: 120 min resolve 7 min detect");
  fireEvent.keyDown(plot, { key: "ArrowLeft" });
  expect(document.querySelector(".readout")).toHaveTextContent("Oct 12: no data resolve 8 min detect");
});

test("every chart has a table with the same values, and a legend for two series", () => {
  render(chart);
  expect(screen.getByText("Resolve", { selector: ".legend span" })).toBeInTheDocument();
  const table = screen.getByRole("table");
  expect(within(table).getAllByRole("row")).toHaveLength(4);
  expect(within(table).getByRole("row", { name: /Oct 12/ })).toHaveTextContent("Oct 128 min");
});

test("columns draw nothing for zero or missing weeks", () => {
  const { container } = render(
    <Chart
      title="Incidents"
      kind="columns"
      x={["a", "b", "c"]}
      series={[{ name: "n", values: [2, 0, null], color: "red" }]}
      format={String}
    />,
  );
  expect(container.querySelectorAll("svg path")).toHaveLength(1);
});

test("the heatmap reads out a hovered cell and lists every cell in its table", () => {
  const { container } = render(<Heatmap cells={[{ weekday: 1, hour: 2, pages: 12 }]} />);
  const cells = container.querySelectorAll("rect");
  expect(cells).toHaveLength(168);
  fireEvent.pointerEnter(cells[24 + 2] as Element); // Tuesday 02:00
  expect(document.querySelector(".readout")).toHaveTextContent("Tue 02:00: 12 pages");
  expect(screen.getByRole("row", { name: /^Tue/ })).toHaveTextContent("Tue001200");
});

test("a sparkline needs two points", () => {
  expect(render(<Sparkline values={[null, 3]} />).container).toBeEmptyDOMElement();
});

test("partial weeks are faded, not dropped, so the bars still add up to the total", () => {
  const { container } = render(
    <Chart
      title="Incidents"
      kind="columns"
      x={["a", "b"]}
      series={[{ name: "n", values: [2, 3], color: "red" }]}
      faded={[true, false]}
      format={String}
    />,
  );
  const bars = container.querySelectorAll("svg path");
  expect([...bars].map((b) => b.getAttribute("opacity"))).toEqual(["0.4", null]);
});

test("a sparkline's line uses the muted text color, not the hairline axis color (3:1 on the card)", () => {
  const { container } = render(<Sparkline values={[1, 3, 2]} />);
  expect(container.querySelector("polyline")).toHaveAttribute("stroke", "var(--muted)");
});

type Row = { name: string | null; incidents: number; hours: number | null };
const rows: Row[] = [
  { name: "auth", incidents: 1, hours: null },
  { name: "cart", incidents: 3, hours: 2 },
  { name: "search", incidents: 3, hours: 5 },
  { name: null, incidents: 2, hours: 1 },
];
const columns: Column<Row>[] = [
  { key: "service", label: "Service", value: (r) => r.name, cell: (r) => r.name ?? "No service recorded" },
  { key: "incidents", label: "Incidents", value: (r) => r.incidents, cell: (r) => r.incidents, highFirst: true },
  { key: "hours", label: "Hours", value: (r) => r.hours, cell: (r) => r.hours ?? "Not enough data", highFirst: true },
];
const table = <SortTable columns={columns} rows={rows} fallback="-incidents" id={(r) => r.name ?? ""} />;
const header = (name: string) => screen.getByRole("columnheader", { name });
const firstCells = () => screen.getAllByRole("rowheader").map((h) => h.textContent);

test("rows sort either way by a column; ties keep their order, and a row with no value is last both ways", () => {
  const names = (sort: string) => sortRows(rows, columns, sort).map((r) => r.name);
  expect(names("-incidents")).toEqual(["cart", "search", null, "auth"]);
  expect(names("incidents")).toEqual(["auth", null, "cart", "search"]);
  expect(names("-hours")).toEqual(["search", "cart", null, "auth"]);
  expect(names("hours")).toEqual([null, "cart", "search", "auth"]);
  expect(names("-service")).toEqual(["search", "cart", "auth", null]);
  expect(names("service")).toEqual(["auth", "cart", "search", null]);
  expect(names("volume")).toEqual(["auth", "cart", "search", null]); // not a column: left as given
  expect(rows[0]?.name).toBe("auth"); // the input is not reordered
});

test("a sortable table starts in its own order and marks the sorted column", () => {
  window.history.replaceState(null, "", "/?tab=services");
  render(table);
  expect(firstCells()).toEqual(["cart", "search", "No service recorded", "auth"]);
  expect(header("Incidents")).toHaveAttribute("aria-sort", "descending");
  expect(header("Incidents").textContent).toBe("Incidents\u00a0↓"); // no-break: the arrow stays on its label's line
  expect(header("Service")).not.toHaveAttribute("aria-sort");
  // The sorted column's link reverses it; any other starts high to low for numbers, A to Z for names.
  const href = (name: string) => within(header(name)).getByRole("link").getAttribute("href");
  expect(href("Incidents")).toBe("/?tab=services&sort=incidents");
  expect(href("Hours")).toBe("/?tab=services&sort=-hours");
  expect(href("Service")).toBe("/?tab=services&sort=service");
  window.history.replaceState(null, "", "/");
});

test("a sortable table follows the sort in the URL, and ignores one that names no column", () => {
  window.history.replaceState(null, "", "/?tab=services&sort=hours");
  const { unmount } = render(table);
  expect(firstCells()).toEqual(["No service recorded", "cart", "search", "auth"]);
  expect(header("Hours")).toHaveAttribute("aria-sort", "ascending");
  expect(header("Hours").textContent).toBe("Hours\u00a0↑");
  expect(within(header("Hours")).getByRole("link")).toHaveAttribute("href", "/?tab=services&sort=-hours");
  unmount();
  window.history.replaceState(null, "", "/?tab=services&sort=-volume");
  render(table);
  expect(firstCells()).toEqual(["cart", "search", "No service recorded", "auth"]);
  expect(header("Incidents")).toHaveAttribute("aria-sort", "descending");
  window.history.replaceState(null, "", "/");
});
