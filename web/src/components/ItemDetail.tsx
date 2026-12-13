import { useEffect, useRef, useState } from "react";
import { ApiError, isAbortError } from "../api/errors";
import type { Item, ItemsApi } from "../api/types";
import { brand, capitalize } from "../brand";
import { fullDate, timeAgo } from "../format";
import { toApiError } from "../hooks/useItems";
import { CloseIcon, DeleteControl, Notice, Spinner } from "./ui";

type Phase =
  | { kind: "loading" }
  | { kind: "ready"; item: Item }
  | { kind: "missing" }
  | { kind: "error"; error: ApiError };

export function ItemDetail({
  id,
  known,
  api,
  onClose,
  onDelete,
  onFresh,
  onMissing,
  onUnauthorized,
}: {
  id: string;
  /** Copy from the list, shown immediately while the fresh copy loads. */
  known: Item | undefined;
  api: ItemsApi;
  onClose: () => void;
  onDelete: (item: Item) => Promise<void>;
  onFresh: (item: Item) => void;
  onMissing: (id: string) => void;
  onUnauthorized: () => void;
}) {
  const [phase, setPhase] = useState<Phase>(known ? { kind: "ready", item: known } : { kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const callbacks = useRef({ onFresh, onMissing, onUnauthorized });
  callbacks.current = { onFresh, onMissing, onUnauthorized };

  useEffect(() => {
    headingRef.current?.focus();
  }, [id]);

  useEffect(() => {
    const controller = new AbortController();
    api
      .getItem(id, controller.signal)
      .then((item) => {
        if (controller.signal.aborted) return;
        setPhase({ kind: "ready", item });
        callbacks.current.onFresh(item);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        const apiError = toApiError(error);
        if (apiError.isNotFound) {
          setPhase({ kind: "missing" });
          callbacks.current.onMissing(id);
          return;
        }
        if (apiError.isUnauthorized) callbacks.current.onUnauthorized();
        // The list copy (if any) stays visible; the error shows beside it.
        setPhase({ kind: "error", error: apiError });
      });
    return () => controller.abort();
  }, [api, id, attempt]);

  const item = phase.kind === "ready" ? phase.item : known;
  const singular = capitalize(brand.itemSingular);

  async function copyId() {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section
      className="card detail"
      aria-labelledby="detail-heading"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div className="detail-head">
        <button type="button" className="back-link" onClick={onClose}>
          ← All {brand.itemPlural}
        </button>
        <button type="button" className="icon-btn close" onClick={onClose} aria-label={`Close ${brand.itemSingular}`} title="Close">
          <CloseIcon />
        </button>
      </div>

      <p className="eyebrow">{singular}</p>
      <h2 id="detail-heading" ref={headingRef} tabIndex={-1} className="detail-title">
        {phase.kind === "missing" ? `${singular} not found` : item ? item.title : `Loading ${brand.itemSingular}…`}
      </h2>

      {phase.kind === "loading" && !item ? (
        <div className="detail-loading">
          <Spinner label={`Loading ${brand.itemSingular}`} />
        </div>
      ) : null}

      {phase.kind === "missing" ? (
        <Notice tone="warning">
          This {brand.itemSingular} doesn't exist or was deleted. It has been removed from your list.
        </Notice>
      ) : null}

      {phase.kind === "error" ? (
        <Notice
          tone="error"
          title={`Couldn't load the latest copy`}
          action={
            <button type="button" className="btn btn-sm" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          }
        >
          {phase.error.message}
        </Notice>
      ) : null}

      {item && phase.kind !== "missing" ? (
        <>
          <dl className="facts">
            <div>
              <dt>ID</dt>
              <dd className="mono-row">
                <code className="mono">{item.id}</code>
                <button type="button" className="text-btn" onClick={copyId}>
                  {copied ? "Copied" : "Copy"}
                </button>
                <span className="sr-only" role="status">
                  {copied ? "ID copied to clipboard" : ""}
                </span>
              </dd>
            </div>
            <div>
              <dt>Created</dt>
              <dd>
                <time dateTime={item.createdAt}>{fullDate(item.createdAt)}</time>
                <span className="dim"> · {timeAgo(item.createdAt)}</span>
              </dd>
            </div>
            <div>
              <dt>Updated</dt>
              <dd>
                <time dateTime={item.updatedAt}>{fullDate(item.updatedAt)}</time>
                <span className="dim"> · {timeAgo(item.updatedAt)}</span>
              </dd>
            </div>
          </dl>
          <div className="detail-actions">
            <DeleteControl itemLabel={`“${item.title}”`} onConfirm={() => onDelete(item)} />
          </div>
        </>
      ) : null}
    </section>
  );
}
