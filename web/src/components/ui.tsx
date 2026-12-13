import type { ReactNode } from "react";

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

export function RefreshIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" />
    </svg>
  );
}
