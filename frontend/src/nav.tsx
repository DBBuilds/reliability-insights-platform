// In-app links. Every view has a URL, so navigation is real links: open in a new tab, middle-click,
// and copy-link all work, and a plain click swaps the view without a page load.
import { createContext, type ReactNode, useContext } from "react";
import { type Tab, urlForView, type View, viewFromUrl } from "./url";

export const TAB_NAMES: Record<Tab, string> = {
  summary: "Summary",
  incidents: "Incidents",
  "on-call": "On-call",
  slos: "SLOs",
  teams: "Teams",
};

/** The view links start from, and how to move to another one. App provides it. */
export const NavContext = createContext<{ view: View; go: (change: Partial<View>) => void } | null>(null);

/** A link to the current view with `to` changed. Without a provider it is a plain link the browser follows. */
export function Link(props: { to: Partial<View>; current?: boolean; className?: string; children: ReactNode }) {
  const nav = useContext(NavContext);
  const view = nav?.view ?? viewFromUrl(window.location.search);
  return (
    <a
      href={`${window.location.pathname}${urlForView({ ...view, ...props.to })}`}
      className={props.className}
      aria-current={props.current ? "page" : undefined}
      onClick={(e) => {
        // Modified and non-primary clicks mean "open elsewhere": leave those to the browser.
        if (!nav || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        nav.go(props.to);
      }}
    >
      {props.children}
    </a>
  );
}
