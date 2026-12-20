import { fireEvent, render, screen } from "@testing-library/react";
import { Link, NavContext } from "./nav";
import type { View } from "./url";

const view: View = { org: "eng", tab: "summary", sort: "", days: 90, from: "", to: "" };

test("a link carries the whole view in its href, so new-tab and copy-link work", () => {
  render(
    <NavContext value={{ view, go: () => {} }}>
      <Link to={{ tab: "slos" }}>SLOs</Link>
      <Link to={{ org: "search", tab: "summary" }}>Search</Link>
    </NavContext>,
  );
  expect(screen.getByRole("link", { name: "SLOs" })).toHaveAttribute("href", "/?org=eng&tab=slos&days=90");
  expect(screen.getByRole("link", { name: "Search" })).toHaveAttribute("href", "/?org=search&days=90");
});

test("a plain click navigates in place; a modified click is left to the browser", () => {
  const go = vi.fn();
  render(
    <NavContext value={{ view, go }}>
      <Link to={{ tab: "slos" }}>SLOs</Link>
    </NavContext>,
  );
  const link = screen.getByRole("link", { name: "SLOs" });
  expect(fireEvent.click(link)).toBe(false); // default prevented: no page load
  expect(go).toHaveBeenCalledExactlyOnceWith({ tab: "slos" });
  for (const modifier of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
    expect(fireEvent.click(link, modifier)).toBe(true); // not prevented: the browser opens a tab or window
  }
  expect(go).toHaveBeenCalledOnce();
});

test("without a provider a link still works: the href comes from the address bar", () => {
  window.history.replaceState(null, "", "/?org=payments&days=180");
  render(<Link to={{ tab: "incidents" }}>Incidents</Link>);
  const link = screen.getByRole("link", { name: "Incidents" });
  expect(link).toHaveAttribute("href", "/?org=payments&tab=incidents&days=180");
  expect(fireEvent.click(link)).toBe(true);
  window.history.replaceState(null, "", "/");
});

test("a link to another tab drops the table sort; a link within the tab keeps it", () => {
  render(
    <NavContext value={{ view: { ...view, tab: "services", sort: "-incidents" }, go: () => {} }}>
      <Link to={{ tab: "teams" }}>Teams</Link>
      <Link to={{ org: "search" }}>Search</Link>
    </NavContext>,
  );
  expect(screen.getByRole("link", { name: "Teams" })).toHaveAttribute("href", "/?org=eng&tab=teams&days=90");
  const kept = "/?org=search&tab=services&sort=-incidents&days=90";
  expect(screen.getByRole("link", { name: "Search" })).toHaveAttribute("href", kept);
});

test("the current page is marked for assistive technology", () => {
  render(
    <Link to={{ tab: "summary" }} current>
      Summary
    </Link>,
  );
  expect(screen.getByRole("link", { name: "Summary" })).toHaveAttribute("aria-current", "page");
});
