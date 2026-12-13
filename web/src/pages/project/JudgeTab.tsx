import { useState, type FormEvent } from "react";
import { messageFrom } from "../../api/errors";
import type { Project } from "../../api/types";
import { Notice } from "../../components/ui";
import { useSession } from "../../session/Session";

const QCAT = { feasibility: "Feasibility", value: "Value", validity: "Real-world validity", conflict: "Conflict" } as const;

export function JudgeTab({ project: p, onChange }: { project: Project; onChange: (p: Project) => void }) {
  const { api, user } = useSession();
  const insights = p.insights?.version === p.version ? p.insights : undefined;
  const questions = p.questions.filter((q) => q.version === p.version);
  const canAnswer = p.ownerId === user.id && (p.status === "questions" || p.status === "stage1");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const open = questions.filter((q) => !q.answer);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setAttempted(true);
    setSaved(false);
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
      setSaved(true);
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  if (!insights) return <p className="dim pad">The AI Judge runs after AI Insights finishes.</p>;

  return (
    <div className="judge">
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

      <form className="card questions" onSubmit={submit} noValidate aria-labelledby="questions-h">
        <h2 id="questions-h" className="card-title">Questions for the team</h2>
        {saved && open.length === 0 ? <Notice tone="success">All questions answered. Stage 1 is open for reviewers.</Notice> : null}
        {saved && open.length > 0 ? <Notice tone="success">Answers saved. {open.length} still open.</Notice> : null}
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
    </div>
  );
}
