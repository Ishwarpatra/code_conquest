import { useId, useState } from "react";
import { messageFrom } from "../../api/errors";
import type { Project } from "../../api/types";
import { Notice } from "../../components/ui";
import { useSession } from "../../session/Session";

/**
 * The optional human gate after the AI Judge and AI Council. The team sees
 * that it is waiting; a reviewer or admin accepts the result or sends it back.
 */
export function HumanGate({ project, onChange }: { project: Project; onChange: (p: Project) => void }) {
  const { api, user } = useSession();
  const id = useId();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<"accept" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const score = project.score;

  if (user.role === "team") {
    return (
      <Notice tone="info" title="Waiting for human review">
        The AI scored this version {score ? `${score.total}/100` : ""}. A reviewer will accept it or send it back with a reason. The score becomes final, and the
        evidence page can be shared, once it is accepted.
      </Notice>
    );
  }

  async function decide(decision: "accept" | "reject") {
    if (decision === "reject" && !reason.trim()) {
      setError("Write a reason so the team knows what to fix.");
      return;
    }
    setBusy(decision);
    setError(null);
    try {
      onChange(await api.decideHuman(project.id, { decision, ...(reason.trim() ? { comment: reason.trim() } : {}) }));
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card human-gate" aria-labelledby={`${id}-title`}>
      <h2 className="card-title" id={`${id}-title`}>Waiting for your review</h2>
      <p className="hint">
        The AI scored this version {score ? `${score.total}/100` : ""}. Read the AI Judge and AI Council tabs, then accept the result or send it back to the team.
      </p>
      <div className="field">
        <label className="field-label" htmlFor={`${id}-reason`}>Reason (needed to send it back)</label>
        <textarea id={`${id}-reason`} className="input textarea" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} readOnly={busy !== null} />
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="btn-row">
        <button type="button" className="btn" disabled={busy !== null} onClick={() => void decide("accept")}>
          {busy === "accept" ? "Accepting…" : "Accept the result"}
        </button>
        <button type="button" className="btn btn-ghost danger" disabled={busy !== null} onClick={() => void decide("reject")}>
          {busy === "reject" ? "Sending back…" : "Send back"}
        </button>
      </div>
    </section>
  );
}
