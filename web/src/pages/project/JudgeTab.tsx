import { useState, type FormEvent } from "react";
import { messageFrom } from "../../api/errors";
import type { JudgeQuestion, Project } from "../../api/types";
import { JudgeScene, type JudgeMood } from "../../components/JudgeRobot";
import { Notice } from "../../components/ui";
import { UploadForm } from "../../components/UploadForm";
import { href } from "../../router";
import { useSession } from "../../session/Session";
import { CouncilGate } from "./CouncilGate";

const QCAT: Record<JudgeQuestion["category"], string> = {
  feasibility: "Can it be built?",
  value: "Is it worth it?",
  validity: "Does it hold up?",
  alternatives: "Does it already exist?",
  conflict: "Claim vs code",
};

export function JudgeTab({ project: p, onChange, reload }: { project: Project; onChange: (p: Project) => void; reload: () => void }) {
  const { api, user } = useSession();
  const insights = p.insights?.version === p.version ? p.insights : undefined;
  const questions = p.questions.filter((q) => q.version === p.version);
  const verdict = p.verdict?.version === p.version ? p.verdict : undefined;
  const isOwner = p.ownerId === user.id;
  const canAnswer = isOwner && p.status === "questions";
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState<string | null>(null);

  const open = questions.filter((q) => !q.answer);
  const asking = open.find((q) => q.id === focused) ?? open[0];

  async function submit(e: FormEvent) {
    e.preventDefault();
    setAttempted(true);
    const answers = open.map((q) => ({ questionId: q.id, answer: (drafts[q.id] ?? "").trim() })).filter((a) => a.answer);
    if (answers.length === 0) {
      setError("Answer at least one question.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onChange(await api.answer(p.id, answers));
      setDrafts({});
      setAttempted(false);
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  if (!insights) return <p className="dim pad">The AI Judge sits after AI Insights finishes.</p>;

  const beyond = ["judge_approved", "council_discuss", "council_questions", "council_debate", "scored"].includes(p.status);
  let mood: JudgeMood = "idle";
  let say: string | undefined;
  let working = false;
  let caption = "The AI Judge is waiting for you to continue from AI Insights.";
  if (p.status === "questions") {
    mood = "asking";
    say = asking ? asking.question : "Thank you. Let me think about that.";
    caption = "The AI Judge has questions for the team.";
  } else if (p.status === "judging") {
    if (p.aiError) {
      mood = "thinking";
      say = "I couldn't finish. Please try again.";
      caption = "The AI Judge could not finish its review.";
    } else {
      working = true;
      caption = "The AI Judge is going through the answers and the code.";
    }
  } else if (p.status === "rejected" && verdict) {
    mood = "reject";
    say = verdict.summary;
    caption = "The AI Judge rejected this version.";
  } else if (beyond && verdict) {
    mood = "approve";
    say = verdict.summary;
    caption = "The AI Judge approved this version.";
  }

  return (
    <div className="judge">
      <div className="judge-hero">
        <JudgeScene mood={mood} say={say} working={working} caption={caption} />

        <div className="judge-side">
          {p.status === "insights" ? (
            <section className="card" aria-labelledby="jwait-h">
              <h2 id="jwait-h" className="card-title">The judge hasn't started</h2>
              <p>The AI Judge reviews the project after AI Insights. It asks about feasibility, value and whether this already exists, then approves or rejects.</p>
              <a className="btn btn-sm" href={href.project(p.id, "insights")}>{isOwner ? "Go to AI Insights to continue" : "See AI Insights"}</a>
            </section>
          ) : null}

          {p.status === "judging" ? (
            <section className="card" role="status" aria-live="polite">
              <h2 className="card-title">{p.aiError ? "The review didn't finish" : "Reviewing…"}</h2>
              <p className="dim">{p.aiError ? p.aiError : "The judge is reading your answers against the code. This usually takes under a minute."}</p>
            </section>
          ) : null}

          {verdict ? <VerdictCard project={p} /> : null}
        </div>
      </div>

      {p.status === "rejected" && isOwner ? (
        <section className="card gate" aria-labelledby="rej-h">
          <span className="gate-tri gate-tri-red" aria-hidden="true" />
          <div className="gate-body">
            <h2 id="rej-h" className="card-title">Fix the reasons above, then upload a new version</h2>
            <p>It goes back through AI Insights and the AI Judge as a fresh review.</p>
            <UploadForm projectId={p.id} onUploaded={reload} />
          </div>
        </section>
      ) : null}

      <CouncilGate project={p} onChange={onChange} />

      <div className="judge-panels">
        <section className="card" aria-labelledby="logic-h">
          <h2 id="logic-h" className="card-title">Logic check</h2>
          <p>{insights.logic}</p>
        </section>
        <section className="card" aria-labelledby="conflicts-h">
          <h2 id="conflicts-h" className="card-title">Conflicts between claims and code <span className="count">{insights.conflicts.length}</span></h2>
          {insights.conflicts.length === 0 ? <p className="dim">No conflicts found between the description and the files.</p> : null}
          <ul className="conflicts">
            {insights.conflicts.map((c, i) => (
              <li key={i} className="conflict">
                <p><span className="tag tag-claim">Claim</span> {c.claim}</p>
                <p><span className="tag tag-seen">Code</span> {c.observed}</p>
                {c.evidence ? <p className="dim small"><code>{c.evidence}</code></p> : null}
              </li>
            ))}
          </ul>
        </section>
      </div>

      {questions.length > 0 ? (
        <form className="card questions" onSubmit={submit} noValidate aria-labelledby="questions-h">
          <h2 id="questions-h" className="card-title">The judge's questions</h2>
          {canAnswer && open.length > 1 ? <p className="hint">Click into a question and the judge reads it out.</p> : null}
          {error ? <Notice tone="error">{error}</Notice> : null}
          <ol className="q-list">
            {questions.map((q) => (
              <li key={q.id} className="q">
                <span className={`tag tag-${q.category}`}>{QCAT[q.category]}</span>
                <p className="q-text" id={`q-${q.id}`}>{q.question}</p>
                {q.answer ? (
                  <blockquote className="answer">{q.answer}</blockquote>
                ) : canAnswer ? (
                  <>
                    <label className="sr-only" htmlFor={`a-${q.id}`}>Your answer</label>
                    <textarea
                      id={`a-${q.id}`}
                      className="input textarea"
                      rows={3}
                      aria-describedby={`q-${q.id}`}
                      aria-invalid={attempted && !(drafts[q.id] ?? "").trim() ? true : undefined}
                      value={drafts[q.id] ?? ""}
                      onFocus={() => setFocused(q.id)}
                      onChange={(e) => setDrafts((d) => ({ ...d, [q.id]: e.target.value }))}
                      readOnly={busy}
                    />
                  </>
                ) : (
                  <p className="dim small">Not answered yet.</p>
                )}
              </li>
            ))}
          </ol>
          {canAnswer && open.length > 0 ? (
            <button type="submit" className="btn" disabled={busy}>{busy ? "Saving…" : "Submit answers"}</button>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}

function VerdictCard({ project: p }: { project: Project }) {
  const v = p.verdict!;
  const ok = v.decision === "approve";
  return (
    <section className={`card verdict verdict-${ok ? "ok" : "no"}`} aria-labelledby="verdict-h">
      <div className="verdict-head">
        <svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true" className="verdict-tri">
          <polygon points={ok ? "12,2 22,21 2,21" : "12,22 22,3 2,3"} fill="currentColor" />
        </svg>
        <h2 id="verdict-h" className="verdict-word">{ok ? "APPROVED" : "REJECTED"}</h2>
        <span className="dim small">by the AI Judge · version {v.version}</span>
      </div>
      <p>{v.summary}</p>
      <h3 className="mini-h">{ok ? "Why" : "Why it was rejected"}</h3>
      <ul className="ticks">{v.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
      <p className="hint">{v.analyser}</p>
    </section>
  );
}
