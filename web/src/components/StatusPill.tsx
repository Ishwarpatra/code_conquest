import type { Band, ProjectStatus } from "../api/types";
import { BAND, STATUS } from "../status";

export function StatusPill({ status }: { status: ProjectStatus }) {
  const s = STATUS[status];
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
