import { useCallback } from "react";
import type { Project } from "../../api/types";
import { BandPill, SeverityTag } from "../../components/StatusPill";
import { Notice, Spinner } from "../../components/ui";
import { fullDate } from "../../format";
import { useLoad } from "../../hooks/useLoad";
import { useSession } from "../../session/Session";
import { CATEGORY, SEVERITY_ORDER } from "../../status";
import { ShareCard } from "./ShareCard";

export function ReportTab({ project, onChange }: { project: Project; onChange: (p: Project) => void }) {
  const { api, user } = useSession();
  // Reload when the project changes so the report is never stale.
  const load = useCallback((signal: AbortSignal) => api.report(project.id, signal), [api, project.id, project.updatedAt]);
  const state = useLoad(load);
  const r = state.data;

  if (state.error) return <Notice tone="error" title="Couldn't load the report">{state.error.message}</Notice>;
  if (!r) return <div className="center-stage"><Spinner label="Loading report…" /></div>;

  const current = r.findings.filter((f) => f.version === r.project.version).sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  return (
    <article className="report" aria-labelledby="report-h">
      <div className="report-head">
        <div>
          <p className="eyebrow">Audit report</p>
          <h2 id="report-h" className="report-title">{r.project.name}</h2>
          <p className="dim">{r.project.ownerName} · version {r.project.version}{r.project.file ? ` · ${r.project.file.name}` : ""} · generated {fullDate(r.generatedAt)}</p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm no-print" onClick={() => window.print()}>Print or save as PDF</button>
      </div>

      {project.ownerId === user.id && project.status === "scored" ? <ShareCard project={project} onChange={onChange} /> : null}

      <section className="card score-card" aria-labelledby="score-h">
        <h3 id="score-h" className="card-title">Approval score</h3>
        {r.score ? (
          <>
            <div className="score-big">
              <span className="score-num">{r.score.total}</span>
              <span className="score-of">/100</span>
              <BandPill band={r.score.band} />
            </div>
            <table className="breakdown">
              <caption className="sr-only">Score by criterion</caption>
              <thead><tr><th scope="col">Criterion</th><th scope="col">Weight</th><th scope="col">Rating</th><th scope="col">Points</th></tr></thead>
              <tbody>
                {r.score.breakdown.map((b) => (
                  <tr key={b.criterion}>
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
            <p className="hint">Average of {r.score.reviewers} Stage 3 reviewer{r.score.reviewers === 1 ? "" : "s"}. Bands: 75+ approved, 50–74 conditional, below 50 not approved.</p>
          </>
        ) : (
          <p className="dim">Not scored yet. The score is set when every Stage 3 reviewer has rated the project.</p>
        )}
      </section>

      {r.insights ? (
        <section className="card" aria-labelledby="rsum-h">
          <h3 id="rsum-h" className="card-title">AI summary</h3>
          <p>{r.insights.summary}</p>
          <p className="dim small">{r.insights.analyser}. AI findings can be wrong or incomplete; this platform supports compliance checks but does not certify legal compliance.</p>
        </section>
      ) : null}

      <section className="card" aria-labelledby="rfind-h">
        <h3 id="rfind-h" className="card-title">Findings (version {r.project.version})</h3>
        {current.length === 0 ? <p className="dim">None.</p> : (
          <table className="table">
            <thead><tr><th scope="col">Severity</th><th scope="col">Issue</th><th scope="col">Evidence</th><th scope="col">Status</th></tr></thead>
            <tbody>
              {current.map((f) => (
                <tr key={f.id}>
                  <td><SeverityTag severity={f.severity} /></td>
                  <td>{f.title}<div className="dim small">{CATEGORY[f.category]}</div></td>
                  <td><code>{f.evidence.file}</code>{f.evidence.location ? `, ${f.evidence.location}` : ""}</td>
                  <td>{f.status === "dismissed" ? `Dismissed: ${f.dismissReason}` : "Open"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card" aria-labelledby="rqa-h">
        <h3 id="rqa-h" className="card-title">AI Judge questions and answers</h3>
        {r.questions.length === 0 ? <p className="dim">None.</p> : (
          <dl className="qa">
            {r.questions.map((q) => (
              <div key={q.id}>
                <dt>v{q.version} · {q.question}</dt>
                <dd>{q.answer ?? <span className="dim">Not answered</span>}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <section className="card" aria-labelledby="rdec-h">
        <h3 id="rdec-h" className="card-title">Decision history</h3>
        {r.decisions.length === 0 ? <p className="dim">No decisions yet.</p> : (
          <table className="table">
            <thead><tr><th scope="col">When</th><th scope="col">Stage</th><th scope="col">Reviewer</th><th scope="col">Decision</th><th scope="col">Comment</th></tr></thead>
            <tbody>
              {r.decisions.map((d) => (
                <tr key={d.id}>
                  <td>{fullDate(d.createdAt)}</td>
                  <td>v{d.version} · {d.stage}</td>
                  <td>{d.reviewerName}<div className="dim small">{d.reviewerTitle}</div></td>
                  <td>{d.decision}</td>
                  <td>{[d.comment, ...d.fixes].filter(Boolean).join(" · ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <details className="card" open={false}>
        <summary className="card-title">Audit log ({r.audit.length} events)</summary>
        <ol className="audit-log">
          {r.audit.map((a, i) => (
            <li key={i}><time dateTime={a.at}>{fullDate(a.at)}</time> · <strong>{a.actorName}</strong> · {a.detail}</li>
          ))}
        </ol>
      </details>
    </article>
  );
}
