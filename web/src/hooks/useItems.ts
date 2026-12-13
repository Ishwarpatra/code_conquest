import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, isAbortError } from "../api/errors";
import type { Item, ItemsApi } from "../api/types";

export interface ItemsState {
  phase: "loading" | "ready" | "error";
  items: Item[];
  /** Latest list-load error. May be set while phase is "ready" if a refresh failed. */
  error: ApiError | null;
  refreshing: boolean;
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  return new ApiError(0, "unknown", error instanceof Error ? error.message : undefined);
}

function newestFirst(items: Item[]): Item[] {
  return [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

/**
 * Item list state for one signed-in user. Mount it under a component keyed
 * by user ID: unmounting aborts in-flight requests, so a slow response for
 * one user can never land in another user's list.
 */
export function useItems(api: ItemsApi) {
  const [state, setState] = useState<ItemsState>({ phase: "loading", items: [], error: null, refreshing: false });
  const loadController = useRef<AbortController | null>(null);
  const lifetime = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);

  const load = useCallback(async () => {
    loadController.current?.abort();
    const controller = new AbortController();
    loadController.current = controller;
    setState((s) => (s.phase === "ready" ? { ...s, refreshing: true } : { ...s, phase: "loading", error: null }));
    try {
      const items = await api.listItems(controller.signal);
      if (controller.signal.aborted) return;
      setState({ phase: "ready", items: newestFirst(items), error: null, refreshing: false });
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      setState((s) => ({ ...s, phase: s.phase === "ready" ? "ready" : "error", error: toApiError(error), refreshing: false }));
    }
  }, [api]);

  useEffect(() => {
    void load();
    return () => loadController.current?.abort();
  }, [load]);

  const add = useCallback(
    async (title: string): Promise<Item> => {
      const item = await api.createItem(title, lifetime.current?.signal);
      setState((s) => ({ ...s, items: [item, ...s.items.filter((i) => i.id !== item.id)] }));
      return item;
    },
    [api],
  );

  const forget = useCallback((id: string) => {
    setState((s) => ({ ...s, items: s.items.filter((i) => i.id !== id) }));
  }, []);

  /** Deletes on the server. A 404 means it is already gone, so it is removed locally too. */
  const remove = useCallback(
    async (id: string): Promise<"deleted" | "alreadyGone"> => {
      try {
        await api.deleteItem(id, lifetime.current?.signal);
        forget(id);
        return "deleted";
      } catch (error) {
        if (error instanceof ApiError && error.isNotFound) {
          forget(id);
          return "alreadyGone";
        }
        throw error;
      }
    },
    [api, forget],
  );

  /** Keeps the list in step when the detail view fetches a fresher copy. */
  const upsert = useCallback((item: Item) => {
    setState((s) => ({ ...s, items: s.items.map((i) => (i.id === item.id ? item : i)) }));
  }, []);

  return { state, load, add, remove, forget, upsert };
}
