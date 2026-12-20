import { MockedProvider } from "@apollo/client/testing/react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { App, orgTree } from "./App";
import { ORG_METRICS, ORGS } from "./queries";
import { metrics, previous } from "./test-fixtures";

test("orgTree puts children under their parent, and treats an unknown parent as a root", () => {
  const orgs = [
    { __typename: "Org" as const, id: "payments", name: "Payments", parentId: "eng" },
    { __typename: "Org" as const, id: "eng", name: "Engineering", parentId: null },
    { __typename: "Org" as const, id: "orphan", name: "Orphan", parentId: "gone" },
  ];
  expect(orgTree(orgs).map((o) => [o.id, o.depth])).toEqual([
    ["eng", 0],
    ["payments", 1],
    ["orphan", 0],
  ]);
});

test("the theme picker applies and remembers the choice", async () => {
  render(
    <MockedProvider mocks={[{ request: { query: ORGS }, result: { data: { orgs: [] } } }]}>
      <App />
    </MockedProvider>,
  );
  const picker = screen.getByRole("combobox", { name: "Theme" });
  expect(picker).toHaveValue("system");
  fireEvent.change(picker, { target: { value: "dark" } });
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(localStorage.getItem("theme")).toBe("dark");
  fireEvent.change(picker, { target: { value: "system" } });
  expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
});

describe("tabs", () => {
  const orgs = [
    { __typename: "Org" as const, id: "eng", name: "Engineering", parentId: null },
    { __typename: "Org" as const, id: "search", name: "Search", parentId: "eng" },
  ];
  const open = (url: string) => {
    window.history.replaceState(null, "", url);
    return render(
      <MockedProvider mocks={[{ request: { query: ORGS }, result: { data: { orgs } } }]}>
        <App />
      </MockedProvider>,
    );
  };
  const tab = (name: string) => within(screen.getByRole("navigation", { name: "Views" })).getByRole("link", { name });
  let scrollTo: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
  });

  test("a tab click changes the URL and the page title, keeps the org and window, and starts at the top", async () => {
    open("/?org=search&days=90");
    await screen.findByRole("option", { name: /Search/ });
    expect(document.title).toBe("Summary · Search · Reliability Insights");
    const before = window.history.length;
    fireEvent.click(tab("SLOs"));
    expect(window.location.search).toBe("?org=search&tab=slos&days=90");
    expect(document.title).toBe("SLOs · Search · Reliability Insights");
    expect(tab("SLOs")).toHaveAttribute("aria-current", "page");
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0);
    expect(window.history.length).toBe(before + 1); // Back returns to the last tab
  });

  test("a click on the current tab adds no history entry", async () => {
    open("/?tab=incidents");
    await screen.findByRole("option", { name: /Search/ });
    const before = window.history.length;
    fireEvent.click(tab("Incidents"));
    expect(window.history.length).toBe(before);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  test("changing the org keeps the tab; a link opened directly lands on its tab", async () => {
    open("/?org=eng&tab=on-call");
    await screen.findByRole("option", { name: /Search/ });
    expect(tab("On-call")).toHaveAttribute("aria-current", "page");
    fireEvent.change(screen.getByRole("combobox", { name: "Org" }), { target: { value: "search" } });
    expect(window.location.search).toBe("?org=search&tab=on-call");
    expect(scrollTo).not.toHaveBeenCalled();
  });

  test("switching tabs inside a custom range adds a history entry; editing the range does not", async () => {
    open("/?org=eng&from=2026-09-01&to=2026-09-30");
    await screen.findByRole("option", { name: /Search/ });
    const before = window.history.length;
    fireEvent.click(tab("Teams"));
    expect(window.location.search).toBe("?org=eng&tab=teams&from=2026-09-01&to=2026-09-30");
    expect(window.history.length).toBe(before + 1);
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-09-29" } });
    expect(window.location.search).toBe("?org=eng&tab=teams&from=2026-09-01&to=2026-09-29");
    expect(window.history.length).toBe(before + 1);
  });

  test("sorting a table changes the URL in place; another tab drops the sort", async () => {
    window.history.replaceState(null, "", "/?org=eng&tab=services");
    const report = {
      request: { query: ORG_METRICS, variables: () => true }, // any window: it follows today's date
      result: { data: { orgMetrics: metrics, previous } },
    };
    render(
      <MockedProvider mocks={[{ request: { query: ORGS }, result: { data: { orgs } } }, report]}>
        <App />
      </MockedProvider>,
    );
    const leadTime = await screen.findByRole("columnheader", { name: "Lead time" });
    const before = window.history.length;
    fireEvent.click(within(leadTime).getByRole("link"));
    expect(window.location.search).toBe("?org=eng&tab=services&sort=-lead-time");
    expect(screen.getByRole("columnheader", { name: "Lead time" })).toHaveAttribute("aria-sort", "descending");
    expect(screen.getAllByRole("rowheader")[0]).toHaveTextContent("auth");
    expect(window.history.length).toBe(before); // Back leaves the table instead of stepping through its sorts
    expect(scrollTo).not.toHaveBeenCalled();
    fireEvent.click(tab("Teams"));
    expect(window.location.search).toBe("?org=eng&tab=teams");
    expect(window.history.length).toBe(before + 1);
  });

  test("Back restores the tab", async () => {
    open("/?tab=slos");
    await screen.findByRole("option", { name: /Search/ });
    window.history.replaceState(null, "", "/?tab=teams");
    fireEvent(window, new PopStateEvent("popstate"));
    expect(tab("Teams")).toHaveAttribute("aria-current", "page");
    expect(document.title).toBe("Teams · Engineering · Reliability Insights");
  });

  test("the filters and tabs stay when orgs fail to load", async () => {
    window.history.replaceState(null, "", "/");
    render(
      <MockedProvider mocks={[{ request: { query: ORGS }, error: new Error("offline") }]}>
        <App />
      </MockedProvider>,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load orgs: offline");
    expect(screen.getByRole("combobox", { name: "Org" })).toBeInTheDocument();
    expect(tab("Summary")).toHaveAttribute("aria-current", "page");
  });
});
