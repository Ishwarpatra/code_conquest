import { useCallback, useEffect, useRef, useState } from "react";
import { isAbortError, messageFrom } from "../api/errors";
import type { ItemsApi } from "../api/types";

export type Health = { state: "checking" } | { state: "ok" } | { state: "down"; message: string };

export function useHealth(api: ItemsApi, enabled: boolean) {
  const [health, setHealth] = useState<Health>({ state: "checking" });
  const controller = useRef<AbortController | null>(null);

  const check = useCallback(async () => {
    controller.current?.abort();
    const c = new AbortController();
    controller.current = c;
    setHealth({ state: "checking" });
    try {
      await api.health(c.signal);
      if (!c.signal.aborted) setHealth({ state: "ok" });
    } catch (error) {
      if (c.signal.aborted || isAbortError(error)) return;
      setHealth({ state: "down", message: messageFrom(error) });
    }
  }, [api]);

  useEffect(() => {
    if (!enabled) return;
    void check();
    return () => controller.current?.abort();
  }, [enabled, check]);

  return { health, check };
}
