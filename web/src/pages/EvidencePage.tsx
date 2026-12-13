import { useCallback, useEffect } from "react";
import type { AuditApi } from "../api/client";
import { BandPill, SeverityTag } from "../components/StatusPill";
import { Notice, Spinner } from "../components/ui";
import { fullDate } from "../format";
import { useLoad } from "../hooks/useLoad";
import { CATEGORY, SEVERITY_ORDER } from "../status";

const DECISION: Record<string, string> = {
  pass: "Passed",
  fixes: "Asked for fixes",
  accept: "Accepted",
  reject: "Rejected",
  score: "Scored",
};

function size(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * The page a recruiter opens: no sign-in, read-only, and limited to what the
 * server chose to publish. It shows who signed the work off, what the AI
 * found, and a fingerprint of the exact file that was reviewed.
 */
export function EvidencePage({ api, token }: { api: AuditApi; token: string }) {
  const load = useCallback((signal: AbortSignal) => api.evidence(token, signal), [api, token]);
  const state = useLoad(load);
  const e = state.data;

  // The link is a secret: keep it out of search results.
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);

  if (state.error) {
    return (
      <div className="center-stage narrow">
        <Notice tone={state.error.isNotFound ? "info" : "error"} title={state.error.isNotFound ? "This evidence page isn't available" : "Couldn't load the evidence page"}>
          {state.error.isNotFound
            ? "The link may be wrong, or the student has switched the page off or replaced it with a newer version. Ask them for a fresh link."
            : state.error.message}
        </Notice>
      </div>
    );
  }
  if (!e) {
    return (
      <div className="center-stage">
        <Spinner label="Loading evidence…" />
      </div>
    );
  }

  const findings = [...e.ai.findings].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const open = findings.filter((f) => f.status === "open").length;

  return (
    <article className="workspace report evidence" aria-labelledby="ev-h">
      <div className="report-head">
        <div>
          <p className="eyebrow">Verified project evidence</p>
          <h1 id="ev-h" className="report-title">{e.project.name}</h1>
          <p className="dim">
            By {e.project.studentName} · version {e.project.version} · signed off {fullDate(e.score.scoredAt)}
          </p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm no-print" onClick={() => window.print()}>Print or save as PDF</button>
      </div>

      <Notice tone="info">{e.notice}</Notice>

      <section className="card" aria-labelledby="ev-claims-h">
        <h2 id="ev-claims-h" className="card-title">What the student says this project does</h2>
        <p className="prewrap">{e.project.claims}</p>
      </section>

      <section className="card score-card" aria-labelledby="ev-score-h">
        <h2 id="ev-score-h" className="card-title">Reviewed score</h2>
        <div className="score-big">
          <span className="score-num">{e.score.total}</span>
          <span className="score-of">/100</span>
          <BandPill band={e.score.band} />
        </div>
        <table className="breakdown">
          <caption className="sr-only">Score by criterion</caption>
          <thead><tr><th scope="col">Criterion</th><th scope="col">Weight</th><th scope="col">Rating</th><th scope="col">Points</th></tr></thead>
          <tbody>
            {e.score.breakdown.map((b) => (
              <tr key={b.label}>
                <th scope="row">{b.label}</th>
                <td>{b.weight}</td>
                <td>
                  <span className="meter" aria-hidden="true"><span style={{ width: `${b.rating * 10}%` }} /></span>
                  {b.rating}/10
                </td>
                <td>{b.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hint">Average of {e.score.reviewers} AI rater{e.score.reviewers === 1 ? "" : "s"}: the AI Council's members, or the AI Judge on the fast track. Bands: 75+ approved, 50–74 conditional, below 50 not approved.</p>
      </section>

      <section className="card" aria-labelledby="ev-sign-h">
        <h2 id="ev-sign-h" className="card-title">Who signed it off</h2>
        <table className="table">
          <thead><tr><th scope="col">Step</th><th scope="col">Signed off by</th><th scope="col">Decision</th><th scope="col">When</th></tr></thead>
          <tbody>
            {e.signoffs.map((s, i) => (
              <tr key={`${s.stage}-${i}`}>
                <td>{s.stage} · {s.stageTitle}</td>
                <td>{s.reviewerName}<div className="dim small">{s.reviewerTitle}</div></td>
                <td>{DECISION[s.decision] ?? s.decision}</td>
                <td>{fullDate(s.at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card" aria-labelledby="ev-ai-h">
        <h2 id="ev-ai-h" className="card-title">What the AI found (reviewable, not a verdict)</h2>
        {e.ai.summary ? <p>{e.ai.summary}</p> : null}
        {e.ai.strengths.length ? (
          <>
            <p className="hint">Strengths it noted:</p>
            <ul>{e.ai.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul>
          </>
        ) : null}
        <p className="dim small">
          Analysed by {e.ai.analyser}. The AI Judge asked the student {e.ai.questionsTotal} question{e.ai.questionsTotal === 1 ? "" : "s"}
          {e.ai.questionsTotal ? ` (${e.ai.questionsAnswered} answered)` : ""} and spotted {e.ai.conflictsFound} conflict{e.ai.conflictsFound === 1 ? "" : "s"} between claims and code.
        </p>
        {findings.length === 0 ? (
          <p className="dim">No findings were recorded.</p>
        ) : (
          <>
            <p className="hint">{findings.length} finding{findings.length === 1 ? "" : "s"}, {open} still open.</p>
            <table className="table">
              <thead><tr><th scope="col">Severity</th><th scope="col">Issue</th><th scope="col">Status</th></tr></thead>
              <tbody>
                {findings.map((f, i) => (
                  <tr key={i}>
                    <td><SeverityTag severity={f.severity} /></td>
                    <td>{f.title}<div className="dim small">{CATEGORY[f.category]}</div></td>
                    <td>{f.status === "dismissed" ? "Dismissed by a reviewer" : "Open"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>

      <section className="card" aria-labelledby="ev-hash-h">
        <h2 id="ev-hash-h" className="card-title">Check it is the same work</h2>
        {e.project.fileSha256 ? (
          <>
            <p>
              The reviewed file{e.project.fileName ? <> <code>{e.project.fileName}</code></> : null}
              {e.project.fileSize !== null ? ` (${size(e.project.fileSize)})` : ""} has this SHA-256 fingerprint:
            </p>
            <p><code className="hash">{e.project.fileSha256}</code></p>
            <p className="hint">
              Ask the student for the file, then compute its fingerprint (<code>certutil -hashfile FILE SHA256</code> on Windows,{" "}
              <code>shasum -a 256 FILE</code> on Mac or Linux). If it matches, it is the exact work that was reviewed.
            </p>
          </>
        ) : (
          <p className="dim">No fingerprint was recorded for this version.</p>
        )}
      </section>

      <p className="dim small">This page shows results only. Source code, reviewer comments and the student's answers are never published here.</p>
    </article>
  );
}
