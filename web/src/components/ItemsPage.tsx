import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, messageFrom } from "../api/errors";
import type { Item, ItemsApi } from "../api/types";
import { brand, capitalize } from "../brand";
import { useItemRoute } from "../hooks/useItemRoute";
import { useItems } from "../hooks/useItems";
import { AddItemForm } from "./AddItemForm";
import { ItemDetail } from "./ItemDetail";
import { ItemList } from "./ItemList";
import { Logo, Notice } from "./ui";

type Flash = { tone: "success" | "error" | "info"; text: string; key: number };

export function ItemsPage({
  api,
  publicMode,
  onSessionExpired,
}: {
  api: ItemsApi;
  publicMode: boolean;
  onSessionExpired: () => void;
}) {
  const { state, load, add, remove, forget, upsert } = useItems(api);
  const [selectedId, select] = useItemRoute();
  const [flash, setFlash] = useState<Flash | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const lastOpened = useRef<string | null>(null);

  const say = useCallback((tone: Flash["tone"], text: string) => {
    setFlash({ tone, text, key: Date.now() });
  }, []);

  useEffect(() => {
    if (!flash || flash.tone === "error") return;
    const timer = window.setTimeout(() => setFlash(null), 5000);
    return () => window.clearTimeout(timer);
  }, [flash]);

  useEffect(() => {
    if (state.error?.isUnauthorized) setSessionExpired(true);
  }, [state.error]);

  // Return keyboard focus to the row that opened the detail view.
  useEffect(() => {
    if (selectedId) {
      lastOpened.current = selectedId;
      return;
    }
    const id = lastOpened.current;
    if (!id) return;
    lastOpened.current = null;
    const link = Array.from(document.querySelectorAll<HTMLElement>("[data-item-id]")).find((el) => el.dataset.itemId === id);
    (link ?? document.getElementById("list-heading"))?.focus();
  }, [selectedId]);

  const markExpired = useCallback(() => setSessionExpired(true), []);

  async function deleteItem(item: Item) {
    try {
      const outcome = await remove(item.id);
      if (selectedId === item.id) select(null);
      say(
        outcome === "deleted" ? "success" : "info",
        outcome === "deleted" ? `Deleted “${item.title}”.` : `“${item.title}” was already deleted.`,
      );
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) markExpired();
      say("error", `Couldn't delete “${item.title}”. ${messageFrom(error)}`);
    }
  }

  const known = selectedId ? state.items.find((i) => i.id === selectedId) : undefined;
  const plural = capitalize(brand.itemPlural);

  return (
    <div className="workspace">
      <div className="intro">
        <p className="eyebrow">Workspace</p>
        <h1>{plural}</h1>
        <p className="lede">
          Add, open and delete {brand.itemPlural} stored by the serverless API. Everything here goes through the same
          endpoints your own product will use.
        </p>
      </div>

      {publicMode ? (
        <Notice tone="warning" title="Shared public demo">
          Sign-in is turned off, so everyone using this API reads and writes one shared public partition. This is not
          private storage. Don't add anything personal or sensitive.
        </Notice>
      ) : null}

      {sessionExpired ? (
        <Notice
          tone="error"
          title="Your session has ended"
          action={
            <button type="button" className="btn btn-sm" onClick={onSessionExpired}>
              Sign in again
            </button>
          }
        >
          The API rejected your sign-in token. Sign in again to keep working.
        </Notice>
      ) : null}

      <div className="flash-region" aria-live="polite" role="status">
        {flash && flash.tone !== "error" ? (
          <div key={flash.key} className={`flash flash-${flash.tone}`}>
            {flash.text}
          </div>
        ) : null}
      </div>
      {flash?.tone === "error" ? (
        <Notice
          tone="error"
          action={
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFlash(null)}>
              Dismiss
            </button>
          }
        >
          {flash.text}
        </Notice>
      ) : null}

      <div className={`layout${selectedId ? " has-selection" : ""}`}>
        <div className="col-main">
          <AddItemForm
            onAdd={add}
            onAdded={(item) => say("success", `Added “${item.title}”.`)}
            onUnauthorized={markExpired}
          />
          <ItemList
            state={state}
            selectedId={selectedId}
            onRefresh={() => void load()}
            onOpen={(id) => select(id)}
            onDelete={deleteItem}
            errorAction={
              state.error?.isUnauthorized ? (
                <button type="button" className="btn btn-sm" onClick={onSessionExpired}>
                  Sign in again
                </button>
              ) : undefined
            }
          />
        </div>

        <div className="col-side">
          {selectedId ? (
            <ItemDetail
              key={selectedId}
              id={selectedId}
              known={known}
              api={api}
              onClose={() => select(null)}
              onDelete={deleteItem}
              onFresh={upsert}
              onMissing={forget}
              onUnauthorized={markExpired}
            />
          ) : (
            <div className="card placeholder" aria-hidden="true">
              <Logo size={28} />
              <p>Pick one from the list to see its details here.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
