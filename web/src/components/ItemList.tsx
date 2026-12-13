import type { ReactNode } from "react";
import type { Item } from "../api/types";
import { brand, capitalize } from "../brand";
import { fullDate, timeAgo } from "../format";
import { itemHref } from "../hooks/useItemRoute";
import type { ItemsState } from "../hooks/useItems";
import { DeleteControl, Notice, RefreshIcon, Spinner } from "./ui";

export function ItemList({
  state,
  selectedId,
  onRefresh,
  onOpen,
  onDelete,
  errorAction,
}: {
  state: ItemsState;
  selectedId: string | null;
  onRefresh: () => void;
  onOpen: (id: string) => void;
  onDelete: (item: Item) => Promise<void>;
  errorAction?: ReactNode;
}) {
  const plural = capitalize(brand.itemPlural);
  const count = state.items.length;
  const busy = state.phase === "loading" || state.refreshing;

  return (
    <section className="card list-card" aria-labelledby="list-heading">
      <div className="list-head">
        <h2 id="list-heading" className="list-title">
          {plural}
          {state.phase === "ready" ? <span className="count">{count}</span> : null}
        </h2>
        <button
          type="button"
          className="icon-btn"
          onClick={onRefresh}
          disabled={busy}
          aria-label={`Refresh ${brand.itemPlural}`}
          title="Refresh"
        >
          {state.refreshing ? <Spinner /> : <RefreshIcon />}
        </button>
      </div>

      {state.error ? (
        <Notice
          tone="error"
          title={state.phase === "error" ? `Couldn't load your ${brand.itemPlural}` : "Couldn't refresh"}
          action={
            errorAction ?? (
              <button type="button" className="btn btn-sm" onClick={onRefresh} disabled={busy}>
                Try again
              </button>
            )
          }
        >
          {state.error.message}
        </Notice>
      ) : null}

      {state.phase === "loading" ? (
        <ul className="rows" aria-busy="true" aria-label={`Loading ${brand.itemPlural}`}>
          {[0, 1, 2].map((i) => (
            <li key={i} className="row skeleton" aria-hidden="true">
              <span className="tri" />
              <span className="sk-lines">
                <span className="sk-line" style={{ width: `${70 - i * 15}%` }} />
                <span className="sk-line short" />
              </span>
            </li>
          ))}
          <li className="sr-only">
            <Spinner label={`Loading ${brand.itemPlural}…`} />
          </li>
        </ul>
      ) : null}

      {state.phase === "ready" && count === 0 ? (
        <div className="empty">
          <span className="empty-art" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <p className="empty-title">No {brand.itemPlural} yet</p>
          <p className="empty-text">Add your first {brand.itemSingular} above. It will show up here.</p>
        </div>
      ) : null}

      {state.phase === "ready" && count > 0 ? (
        <ul className="rows" aria-busy={state.refreshing || undefined}>
          {state.items.map((item) => (
            <li key={item.id} className={`row${item.id === selectedId ? " selected" : ""}`}>
              <span className="tri" aria-hidden="true" />
              <a
                className="row-open"
                href={itemHref(item.id)}
                aria-current={item.id === selectedId ? "true" : undefined}
                data-item-id={item.id}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                  e.preventDefault();
                  onOpen(item.id);
                }}
              >
                <span className="row-title">{item.title}</span>
                <span className="row-meta">
                  Added <time dateTime={item.createdAt} title={fullDate(item.createdAt)}>{timeAgo(item.createdAt)}</time>
                </span>
              </a>
              <DeleteControl compact itemLabel={`“${item.title}”`} onConfirm={() => onDelete(item)} />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
