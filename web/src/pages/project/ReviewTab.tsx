import { useCallback, useState, type FormEvent } from "react";
import { emptyRatings } from "../../api/client";
import { messageFrom } from "../../api/errors";
import type { Decision, Project, Ratings, Review, Stage, UserProfile } from "../../api/types";
import { Notice } from "../../components/ui";
import { fullDate } from "../../format";
import { useLoad } from "../../hooks/useLoad";
import { useSession } from "../../session/Session";
import { scorePreview } from "../../status";

const STAGES: Stage[] = [1, 2, 3];
const DECISION_LABEL: Record<Decision, string> = { pass: "Passed", fixes: "Fixes requested", accept: "Accepted", reject: "Rejected", score: "Scored" };

export function ReviewTab({ project: p, onChange }: { project: Project; onChange: (p: Project) => void }) {
  const { api, user } = useSession();
  const canSeeUsers = user.role !== "team";
  const loadUsers = useCallback((signal: AbortSignal) => (canSeeUsers ? api.users(signal) : Promise.resolve([] as UserProfile[])), [api, canSeeUsers]);
  const users = useLoad(loadUsers);
  const nameOf = (id: string) => users.data?.find((u) => u.id === id);
  const open = p.status === "stage1" ? 1 : p.status === "stage2" ? 2 : p.status === "stage3" ? 3 : null;
  const earlier = p.reviews.filter((r) => r.version !== p.version);

  return (
    <div className="review">
      <p className="dim">
        Stages open in order. Every reviewer assigned to a stage must approve before the project moves on. Reviewers can't
        review their own project.
      </p>
      <div className="stage-grid">
        {STAGES.map((stage) => (
          <StageCard
            key={stage}
            project={p}
            stage={stage}
            isOpen={open === stage}
            users={users.data ?? []}
            nameOf={nameOf}
            onChange={onChange}
          />
        ))}
      </div>
      {earlier.length ? (
        <details className="card history">
          <summary>Decisions on earlier versions ({earlier.length})</summary>
          <ul className="decisions">{earlier.map((r) => <DecisionItem key={r.id} review={r} showVersion />)}</ul>
        </details>
      ) : null}
    </div>
  );
}

function StageCard({
  project: p,
  stage,
  isOpen,
  users,
  nameOf,
  onChange,
}: {
  project: Project;
  stage: Stage;
  isOpen: boolean;
  users: UserProfile[];
  nameOf: (id: string) => UserProfile | undefined;
  onChange: (p: Project) => void;
}) {
  const { config, user } = useSession();
  const info = config.stages[String(stage) as "1"];
  const assigned = p.assignments[String(stage) as "1"];
  const reviews = p.reviews.filter((r) => r.version === p.version && r.stage === stage);
  const mine = reviews.find((r) => r.reviewerId === user.id);
  const canDecide = isOpen && assigned.includes(user.id) && !mine && p.ownerId !== user.id;
  const [editing, setEditing] = useState(false);
  const stateLabel = isOpen
    ? "Open"
    : stage === 1 && p.status === "fixes_needed"
      ? "Fixes requested"
      : stage === 2 && p.status === "rejected"
        ? "Rejected"
        : reviews.length
          ? "Done"
          : "Not open yet";

  return (
    <section className={`card stage-card${isOpen ? " open" : ""}`} aria-labelledby={`stage-${stage}-h`}>
      <div className="stage-head">
        <h2 id={`stage-${stage}-h`} className="card-title">Stage {stage} · {info.title}</h2>
        <span className={`status ${isOpen ? "status-action" : stateLabel === "Done" ? "status-good" : stateLabel === "Not open yet" ? "status-neutral" : "status-bad"}`}>{stateLabel}</span>
      </div>
      <p className="hint">{info.outcome}</p>

      <h3 className="mini-h">Reviewers</h3>
      {assigned.length === 0 ? (
        <Notice tone="warning">No reviewers assigned. An admin must assign at least one before this stage can be decided.</Notice>
      ) : (
        <ul className="reviewers">
          {assigned.map((id) => {
            const r = reviews.find((x) => x.reviewerId === id);
            const u = nameOf(id);
            return (
              <li key={id} className={r ? "decided" : "pending"}>
                <span className="rv-mark" aria-hidden="true" />
                <span>
                  <strong>{r?.reviewerName ?? u?.name ?? (id === user.id ? user.name : "Assigned reviewer")}</strong>
                  <span className="dim"> {r?.reviewerTitle ?? u?.title ?? ""}</span>
                </span>
                <span className="rv-state">{r ? DECISION_LABEL[r.decision] : "Pending"}</span>
              </li>
            );
          })}
        </ul>
      )}
      {user.role === "admin" ? (
        editing ? (
          <AssignEditor project={p} stage={stage} users={users} onDone={(next) => { if (next) onChange(next); setEditing(false); }} />
        ) : (
          <button type="button" className="text-btn" onClick={() => setEditing(true)}>Edit reviewers</button>
        )
      ) : null}

      {reviews.length ? (
        <>
          <h3 className="mini-h">Decisions</h3>
          <ul className="decisions">{reviews.map((r) => <DecisionItem key={r.id} review={r} />)}</ul>
        </>
      ) : null}

      {canDecide ? <DecisionForm project={p} stage={stage} onChange={onChange} /> : null}
      {isOpen && mine ? <p className="hint">You recorded your decision. Waiting for the other reviewers.</p> : null}
    </section>
  );
}

function DecisionItem({ review: r, showVersion = false }: { review: Review; showVersion?: boolean }) {
  const { config } = useSession();
  const checklist = config.stages[String(r.stage) as "1"].checklist;
  return (
    <li className={`decision decision-${r.decision}`}>
      <div className="decision-top">
        <strong>{r.reviewerName}</strong>
        <span className="dim">{r.reviewerTitle}</span>
        <span className="decision-label">{DECISION_LABEL[r.decision]}{showVersion ? ` · v${r.version}, Stage ${r.stage}` : ""}</span>
      </div>
      {r.comment ? <p>{r.comment}</p> : null}
      {r.fixes.length ? <ul className="fix-list">{r.fixes.map((f) => <li key={f}>{f}</li>)}</ul> : null}
      {r.ratings ? (
        <p className="dim small">
          {config.criteria.map((c) => `${c.label} ${r.ratings![c.id]}`).join(" · ")} → {scorePreview(r.ratings, config.criteria)}/100
        </p>
      ) : null}
      <p className="dim small">
        {checklist.map((c) => `${r.checklist[c.id] ? "✓" : "✗"} ${c.label}`).join("  ")}
      </p>
      <p className="dim small">{fullDate(r.createdAt)}</p>
    </li>
  );
}

function DecisionForm({ project, stage, onChange }: { project: Project; stage: Stage; onChange: (p: Project) => void }) {
  const { api, config } = useSession();
  const info = config.stages[String(stage) as "1"];
  const [checklist, setChecklist] = useState<Record<string, boolean>>({});
  const [comment, setComment] = useState("");
  const [fixes, setFixes] = useState("");
  const [ratings, setRatings] = useState<Ratings>(emptyRatings);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Decision | null>(null);

  async function decide(decision: Decision) {
    setError(null);
    const fixList = fixes.split("\n").map((f) => f.trim()).filter(Boolean);
    if (decision === "fixes" && fixList.length === 0 && !comment.trim()) {
      setError("List at least one fix (one per line), or explain what needs fixing.");
      return;
    }
    if (decision === "reject" && !comment.trim()) {
      setError("A rejection needs a written reason. Add a short description.");
      return;
    }
    if (["pass", "accept", "score"].includes(decision) && info.checklist.some((item) => !checklist[item.id])) {
      setError("Confirm every checklist item before recording this decision.");
      return;
    }
    setBusy(decision);
    try {
      onChange(await api.review(project.id, { stage, decision, comment: comment.trim(), fixes: fixList, checklist, ...(stage === 3 ? { ratings } : {}) }));
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(null);
    }
  }

  const prevent = (e: FormEvent) => e.preventDefault();
  const total = scorePreview(ratings, config.criteria);

  return (
    <form className="decision-form" onSubmit={prevent} noValidate aria-label={`Your Stage ${stage} decision`}>
      <h3 className="mini-h">Your decision</h3>
      <fieldset className="checklist">
        <legend>Checklist</legend>
        {info.checklist.map((c) => (
          <label key={c.id} className="check">
            <input type="checkbox" checked={checklist[c.id] ?? false} onChange={(e) => setChecklist((s) => ({ ...s, [c.id]: e.target.checked }))} />
            <span>{c.label}</span>
          </label>
        ))}
      </fieldset>

      {stage === 3 ? (
        <fieldset className="ratings">
          <legend>Ratings (0 to 10)</legend>
          {config.criteria.map((c) => (
            <div key={c.id} className="rating">
              <label htmlFor={`r-${c.id}`}>{c.label} <span className="dim">× {c.weight}</span></label>
              <input id={`r-${c.id}`} type="range" min={0} max={10} step={1} value={ratings[c.id]}
                onChange={(e) => setRatings((r) => ({ ...r, [c.id]: Number(e.target.value) }))} aria-valuetext={`${ratings[c.id]} out of 10`} />
              <output htmlFor={`r-${c.id}`} className="rating-val">{ratings[c.id]}</output>
            </div>
          ))}
          <p className="score-preview" aria-live="polite">
            Your score: <strong>{total}</strong>/100 · {total >= 75 ? "approved" : total >= 50 ? "conditional" : "not approved"}
          </p>
        </fieldset>
      ) : null}

      {stage === 1 ? (
        <div className="field">
          <label className="field-label" htmlFor="fixes">Fixes for the team (one per line)</label>
          <textarea id="fixes" className="input textarea" rows={3} value={fixes} onChange={(e) => setFixes(e.target.value)} />
        </div>
      ) : null}
      <div className="field">
        <label className="field-label" htmlFor="comment">{stage === 2 ? "Comment (required to reject)" : "Comment"}</label>
        <textarea id="comment" className="input textarea" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="row-actions">
        {stage === 1 ? (
          <>
            <button type="button" className="btn" disabled={!!busy} onClick={() => decide("pass")}>{busy === "pass" ? "Saving…" : "Pass to Stage 2"}</button>
            <button type="button" className="btn btn-ghost" disabled={!!busy} onClick={() => decide("fixes")}>{busy === "fixes" ? "Saving…" : "Request fixes"}</button>
          </>
        ) : stage === 2 ? (
          <>
            <button type="button" className="btn" disabled={!!busy} onClick={() => decide("accept")}>{busy === "accept" ? "Saving…" : "Accept"}</button>
            <button type="button" className="btn btn-danger" disabled={!!busy} onClick={() => decide("reject")}>{busy === "reject" ? "Saving…" : "Reject"}</button>
          </>
        ) : (
          <button type="button" className="btn" disabled={!!busy} onClick={() => decide("score")}>{busy ? "Saving…" : "Submit score"}</button>
        )}
      </div>
    </form>
  );
}

function AssignEditor({ project, stage, users, onDone }: { project: Project; stage: Stage; users: UserProfile[]; onDone: (p: Project | null) => void }) {
  const { api } = useSession();
  const key = String(stage) as "1";
  const [picked, setPicked] = useState<string[]>(project.assignments[key]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const eligible = users.filter((u) => u.role !== "team" && u.id !== project.ownerId);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      onDone(await api.setAssignments(project.id, { [key]: picked }));
    } catch (e) {
      setError(messageFrom(e));
      setBusy(false);
    }
  }

  return (
    <fieldset className="assign">
      <legend>Reviewers for Stage {stage}</legend>
      {eligible.map((u) => (
        <label key={u.id} className="check">
          <input type="checkbox" checked={picked.includes(u.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, u.id] : p.filter((x) => x !== u.id)))} />
          <span>{u.name} <span className="dim">{u.title}</span></span>
        </label>
      ))}
      {error ? <p className="field-error" role="alert">{error}</p> : null}
      <div className="row-actions">
        <button type="button" className="btn btn-sm" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save reviewers"}</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onDone(null)}>Cancel</button>
      </div>
    </fieldset>
  );
}
