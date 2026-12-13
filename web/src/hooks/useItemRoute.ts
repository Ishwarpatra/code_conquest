import { useCallback, useSyncExternalStore } from "react";

const PATTERN = /^#\/items\/(.+)$/;

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
  };
}

function snapshot(): string | null {
  const match = PATTERN.exec(window.location.hash);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

export function itemHref(id: string): string {
  return `#/items/${encodeURIComponent(id)}`;
}

/**
 * The open item lives in the URL hash (#/items/<id>), so it can be linked,
 * reloaded and closed with the browser's back button. Hash routing needs no
 * server rewrite rules on static hosting.
 */
export function useItemRoute(): [string | null, (id: string | null) => void] {
  const selected = useSyncExternalStore(subscribe, snapshot, () => null);

  const select = useCallback((id: string | null) => {
    if (id) {
      window.location.hash = itemHref(id);
    } else if (snapshot() !== null) {
      window.history.pushState(null, "", window.location.pathname + window.location.search);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
  }, []);

  return [selected, select];
}
