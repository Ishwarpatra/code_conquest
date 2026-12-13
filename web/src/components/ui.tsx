import { useEffect, useRef, useState, type ReactNode } from "react";

export function Logo({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" className="logo-mark">
      <path d="M10 1 19 18H1z" fill="none" stroke="var(--accent-hi)" strokeWidth="2" strokeLinejoin="round" />
      <path d="M10 7l4.5 9h-9z" fill="var(--teal)" />
    </svg>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="spinner" role={label ? "status" : undefined}>
      <span className="spinner-tri" aria-hidden="true" />
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  );
}

export type NoticeTone = "info" | "success" | "warning" | "error";

export function Notice({
  tone,
  title,
  children,
  action,
}: {
  tone: NoticeTone;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={`notice notice-${tone}`} role={tone === "error" ? "alert" : undefined}>
      <span className="notice-mark" aria-hidden="true" />
      <div className="notice-body">
        {title ? <strong className="notice-title">{title}</strong> : null}
        <div>{children}</div>
      </div>
      {action ? <div className="notice-action">{action}</div> : null}
    </div>
  );
}

/**
 * Two-step delete: the first press asks, the second deletes. Keyboard
 * focus moves to "Cancel" so a stray Enter never deletes anything.
 */
export function DeleteControl({
  itemLabel,
  onConfirm,
  compact = false,
}: {
  itemLabel: string;
  onConfirm: () => Promise<void>;
  compact?: boolean;
}) {
  const [phase, setPhase] = useState<"idle" | "confirm" | "busy">("idle");
  const cancelRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (phase === "confirm") cancelRef.current?.focus();
    if (phase === "idle" && returnFocus.current) {
      returnFocus.current = false;
      triggerRef.current?.focus();
    }
  }, [phase]);

  if (phase === "idle") {
    return (
      <button
        ref={triggerRef}
        type="button"
        className={compact ? "icon-btn danger" : "btn btn-ghost danger"}
        aria-label={compact ? `Delete ${itemLabel}` : undefined}
        title={compact ? "Delete" : undefined}
        onClick={() => setPhase("confirm")}
      >
        <TrashIcon />
        {compact ? null : <span>Delete</span>}
      </button>
    );
  }

  return (
    <div
      className="confirm"
      role="group"
      aria-label={`Confirm delete of ${itemLabel}`}
      onKeyDown={(e) => {
        if (e.key === "Escape" && phase === "confirm") {
          e.stopPropagation();
          returnFocus.current = true;
          setPhase("idle");
        }
      }}
    >
      <span className="confirm-q">Delete?</span>
      <button
        type="button"
        className="btn btn-danger btn-sm"
        disabled={phase === "busy"}
        onClick={async () => {
          setPhase("busy");
          try {
            await onConfirm();
          } finally {
            if (mounted.current) setPhase("idle");
          }
        }}
      >
        {phase === "busy" ? "Deleting…" : "Delete"}
      </button>
      <button
        ref={cancelRef}
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={phase === "busy"}
        onClick={() => {
          returnFocus.current = true;
          setPhase("idle");
        }}
      >
        Cancel
      </button>
    </div>
  );
}

export function TrashIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4" />
    </svg>
  );
}

export function RefreshIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
      <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
    </svg>
  );
}
