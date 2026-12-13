import { useSyncExternalStore } from "react";

export type Tab = "insights" | "judge" | "council" | "report";
export const TABS: Tab[] = ["insights", "judge", "council", "report"];

export type Route =
  | { name: "dashboard" }
  | { name: "admin" }
  | { name: "evidence"; token: string }
  | { name: "signin" }
  | { name: "project"; id: string; tab: Tab };

export function parseRoute(hash: string): Route {
  // Public, sign-in-free page for a signed-off project. The token is the secret in the link.
  const ev = /^#\/evidence\/([^/]+)\/?$/.exec(hash);
  if (ev?.[1]) {
    try {
      return { name: "evidence", token: decodeURIComponent(ev[1]) };
    } catch {
      return { name: "dashboard" };
    }
  }
  const m = /^#\/projects\/([^/]+)(?:\/([a-z]+))?\/?$/.exec(hash);
  if (m?.[1]) {
    let id = "";
    try {
      id = decodeURIComponent(m[1]);
    } catch {
      return { name: "dashboard" };
    }
    const tab = TABS.includes(m[2] as Tab) ? (m[2] as Tab) : "insights";
    return { name: "project", id, tab };
  }
  if (hash === "#/admin") return { name: "admin" };
  if (hash === "#/signin") return { name: "signin" };
  return { name: "dashboard" };
}

export const href = {
  dashboard: () => "#/",
  admin: () => "#/admin",
  evidence: (token: string) => `#/evidence/${encodeURIComponent(token)}`,
  signin: () => "#/signin",
  project: (id: string, tab: Tab = "insights") => `#/projects/${encodeURIComponent(id)}/${tab}`,
};

function subscribe(cb: () => void) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}

/** Hash routing: works on any static host with no rewrite rules. */
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => "");
  return parseRoute(hash);
}

export function navigate(to: string): void {
  if (window.location.hash !== to) window.location.hash = to;
}
