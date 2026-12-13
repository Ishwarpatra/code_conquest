import { useState, type FormEvent } from "react";
import { messageFrom } from "../../api/errors";
import type { Finding, FindingCategory, Project, Severity } from "../../api/types";
import { SeverityTag } from "../../components/StatusPill";
import { Notice } from "../../components/ui";
import { fullDate } from "../../format";
import { useSession } from "../../session/Session";
import { CATEGORY, SEVERITY_ORDER } from "../../status";

const SOURCE: Record<Finding["source"], string> = { ai: "AI", scanner: "Scanner", reviewer: "Reviewer" };

export function InsightsTab({ project: p, onChange }: { project: Project; onChange: (p: Project) => void }) {
  const { user } = useSession();
  const insights = p.insights?.version === p.version ? p.insights : undefined;
  const findings = p.findings
    .filter((f) => f.version === p.version)
    .sort((a, b) => Number(a.status === "dismissed") - Number(b.status === "dismissed") || SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const canOverride = user.role !== "team";
  const counts = (["high", "medium", "low"] as Severity[]).map((s) => [s, findings.filter((f) => f.status === "open" && f.severity === s).length] as const);

  if (!insights) {
    return <p className="dim pad">{p.status === "analysing" ? "AI Insights appear here when the analysis finishes." : "No analysis for this version yet."}</p>;
  }

  return (
    <div className="insights">
      <section className="card insights-summary" aria-labelledby="summary-h">
        <h2 id="summary-h" className="card-title">Summary</h2>
        <p>{insights.summary}</p>
        {insights.strengths.length ? (
          <>
            <h3 className="mini-h">Strengths</h3>
            <ul className="ticks">{insights.strengths.map((s) => <li key={s}>{s}</li>)}</ul>
          </>
        ) : null}
        <div className="sev-counts" aria-label="Open findings by severity">
          {counts.map(([s, n]) => (
            <span key={s} className={`sev-count sev-${s}`}><strong>{n}</strong> {s}</span>
          ))}
        </div>
        <details className="files">
          <summary>{insights.filesAnalysed.length} file{insights.filesAnalysed.length === 1 ? "" : "s"} analysed{insights.filesSkipped.length ? `, ${insights.filesSkipped.length} skipped` : ""}</summary>
          <ul className="file-list">
            {insights.filesAnalysed.map((f) => <li key={f}><code>{f}</code></li>)}
            {insights.filesSkipped.map((f) => <li key={`s-${f.path}`} className="dim"><code>{f.path}</code> — {f.reason}</li>)}
          </ul>
        </details>
        <p className="hint">
          {insights.analyser} · {fullDate(insights.analysedAt)}
          {insights.droppedFindings ? ` · ${insights.droppedFindings} model finding${insights.droppedFindings === 1 ? "" : "s"} discarded for failing validation` : ""}
        </p>
      </section>

      <section className="card findings" aria-labelledby="findings-h">
        <div className="list-head">
          <h2 id="findings-h" className="card-title">Findings <span className="count">{findings.length}</span></h2>
        </div>
        {findings.length === 0 ? <p className="empty-text pad">No findings for this version. Reviewers still apply their own checklist.</p> : null}
        <ul className="finding-list">
          {findings.map((f) => (
            <FindingRow key={f.id} project={p} finding={f} canOverride={canOverride} onChange={onChange} />
          ))}
        </ul>
        {canOverride ? <AddFinding project={p} onChange={onChange} /> : null}
      </section>
    </div>
  );
}

function FindingRow({ project, finding: f, canOverride, onChange }: { project: Project; finding: Finding; canOverride: boolean; onChange: (p: Project) => void }) {
  const { api } = useSession();
  const [dismissing, setDismissing] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function update(status: "open" | "dismissed") {
    if (status === "dismissed" && !reason.trim()) {
      setError("Say why this finding doesn't apply.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onChange(await api.updateFinding(project.id, f.id, status === "dismissed" ? { status, reason: reason.trim() } : { status }));
      setDismissing(false);
      setReason("");
    } catch (e) {
      setError(messageFrom(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={`finding${f.status === "dismissed" ? " dismissed" : ""}`}>
      <div className="finding-top">
        <SeverityTag severity={f.severity} />
        <span className="finding-cat">{CATEGORY[f.category]}</span>
        <span className="finding-src">{SOURCE[f.source]}{f.addedBy ? ` · ${f.addedBy}` : ""}</span>
      </div>
      <h3 className="finding-title">{f.title}</h3>
      <p className="finding-ev">
        <code>{f.evidence.file}</code>
        {f.evidence.location ? <span>, {f.evidence.location}</span> : null}
        {f.evidence.excerpt ? <span className="excerpt"> — {f.evidence.excerpt}</span> : null}
      </p>
      {f.fix ? <p className="finding-fix"><strong>Suggested fix:</strong> {f.fix}</p> : null}
      {f.status === "dismissed" ? <p className="dim small">Dismissed by {f.dismissedBy}: {f.dismissReason}</p> : null}
      {canOverride ? (
        <div className="finding-actions">
          {f.status === "open" && !dismissing ? (
            <button type="button" className="text-btn" onClick={() => setDismissing(true)}>Dismiss…</button>
          ) : null}
          {f.status === "dismissed" ? (
            <button type="button" className="text-btn" onClick={() => update("open")} disabled={busy}>Restore</button>
          ) : null}
          {dismissing ? (
            <div className="inline-form">
              <label className="sr-only" htmlFor={`reason-${f.id}`}>Reason for dismissing</label>
              <input id={`reason-${f.id}`} className="input input-sm" placeholder="Why doesn't this apply?" value={reason} onChange={(e) => setReason(e.target.value)} />
              <button type="button" className="btn btn-sm" onClick={() => update("dismissed")} disabled={busy}>Dismiss</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setDismissing(false); setError(null); }}>Cancel</button>
            </div>
          ) : null}
          {error ? <p className="field-error" role="alert">{error}</p> : null}
        </div>
      ) : null}
    </li>
  );
}

function AddFinding({ project, onChange }: { project: Project; onChange: (p: Project) => void }) {
  const { api } = useSession();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [severity, setSeverity] = useState<Severity>("medium");
  const [category, setCategory] = useState<FindingCategory>("validity");
  const [file, setFile] = useState("");
  const [fix, setFix] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError("Describe the issue.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onChange(await api.addFinding(project.id, { title: title.trim(), severity, category, file: file.trim(), fix: fix.trim() }));
      setOpen(false);
      setTitle("");
      setFile("");
      setFix("");
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="pad">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>Add a finding</button>
      </div>
    );
  }
  return (
    <form className="add-finding" onSubmit={submit} noValidate>
      <h3 className="mini-h">Add a finding the AI missed</h3>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="field">
        <label className="field-label" htmlFor="af-title">Issue</label>
        <input id="af-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="field-grid">
        <div className="field">
          <label className="field-label" htmlFor="af-sev">Severity</label>
          <select id="af-sev" className="input" value={severity} onChange={(e) => setSeverity(e.target.value as Severity)}>
            <option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor="af-cat">Category</label>
          <select id="af-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value as FindingCategory)}>
            {Object.entries(CATEGORY).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </div>
      </div>
      <div className="field">
        <label className="field-label" htmlFor="af-file">Evidence (file and location, optional)</label>
        <input id="af-file" className="input" value={file} onChange={(e) => setFile(e.target.value)} />
      </div>
      <div className="field">
        <label className="field-label" htmlFor="af-fix">Suggested fix (optional)</label>
        <input id="af-fix" className="input" value={fix} onChange={(e) => setFix(e.target.value)} />
      </div>
      <div className="row-actions">
        <button type="submit" className="btn btn-sm" disabled={busy}>{busy ? "Adding…" : "Add finding"}</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}
