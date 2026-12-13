import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, isAbortError, messageFrom } from "../api/errors";

export interface Loaded<T> {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  reload: () => void;
  set: (value: T) => void;
}

/**
 * Loads data, aborts on unmount, and optionally polls while `pollWhile`
 * says the data is still changing (e.g. a project being analysed).
 */
export function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, pollWhile?: (data: T) => boolean, intervalMs = 2000): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const pollRef = useRef(pollWhile);
  pollRef.current = pollWhile;

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    setLoading(true);
    load(controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        setData(value);
        setError(null);
        setLoading(false);
        if (pollRef.current?.(value)) timer = window.setTimeout(() => setTick((n) => n + 1), intervalMs);
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted || isAbortError(e)) return;
        setError(e instanceof ApiError ? e : new ApiError(0, "unknown", messageFrom(e)));
        setLoading(false);
      });
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [load, tick, intervalMs]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  const set = useCallback((value: T) => {
    setData(value);
    if (pollRef.current?.(value)) setTick((n) => n + 1);
  }, []);
  return { data, error, loading, reload, set };
}
