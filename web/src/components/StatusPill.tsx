import type { Band, ProjectStatus } from "../api/types";
import { BAND, STATUS } from "../status";

export function StatusPill({ status }: { status: ProjectStatus }) {
  // Projects saved before the AI Council flow can carry an old status; show it rather than crash.
  const s = STATUS[status] ?? { label: String(status).replace(/_/g, " "), tone: "neutral" };
  return <span className={`status status-${s.tone}`}>{s.label}</span>;
}

export function BandPill({ band, total }: { band: Band; total?: number }) {
  const b = BAND[band];
  return (
    <span className={`status status-${b.tone}`}>
      {total !== undefined ? `${total}/100 · ` : ""}
      {b.label}
    </span>
  );
}

export function SeverityTag({ severity }: { severity: "high" | "medium" | "low" }) {
  return <span className={`sev sev-${severity}`}>{severity}</span>;
}
