import { useState } from "react";
import { messageFrom } from "../../api/errors";
import type { Project } from "../../api/types";
import { Notice } from "../../components/ui";
import { href, navigate } from "../../router";
import { useSession } from "../../session/Session";

const TIER_WORD = { fast: "fast track", standard: "standard council", full: "full council" } as const;

/** After the AI Judge approves: ask before moving on. A small, clean project may not need a council at all. */
export function CouncilGate({ project: p, onChange }: { project: Project; onChange: (p: Project) => void }) {
  const { api, user } = useSession();
  const [busy, setBusy] = useState<"go" | "finish" | "anyway" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const plan = p.council?.plan;
  if (p.status !== "judge_approved" || !plan) return null;
  const isOwner = p.ownerId === user.id;
  const fast = plan.tier === "fast";

  async function go(kind: "go" | "finish" | "anyway") {
    setBusy(kind);
    setError(null);
    try {
      const next = await api.advance(p.id, kind === "anyway" ? { convene: true } : {});
      onChange(next);
      navigate(href.project(p.id, next.status === "scored" ? "report" : "council"));
    } catch (e) {
      setError(messageFrom(e));
      setBusy(null);
    }
  }

  return (
    <section className="card gate" aria-labelledby="cgate-h">
      <span className="gate-tri gate-tri-teal" aria-hidden="true" />
      <div className="gate-body">
        <h2 id="cgate-h" className="card-title">{fast ? "The AI Council isn't needed for this one" : "Send it to the AI Council?"}</h2>
        <p>{plan.reason}</p>
        <p className="hint">
          {fast
            ? "The judge's ratings give the score. You can still ask for a council."
            : `A ${TIER_WORD[plan.tier]} of ${plan.seats.length} will sit, chosen for what this project needs. They discuss it, ask you their own questions, then debate and score it.`}
        </p>
        {error ? <Notice tone="error">{error}</Notice> : null}
        {isOwner ? (
          <div className="row-actions">
            {fast ? (
              <>
                <button type="button" className="btn" onClick={() => go("finish")} disabled={busy !== null}>{busy === "finish" ? "Scoring…" : "Finish with the judge's score"}</button>
                <button type="button" className="btn btn-ghost" onClick={() => go("anyway")} disabled={busy !== null}>{busy === "anyway" ? "Convening…" : "Convene the council anyway"}</button>
              </>
            ) : (
              <button type="button" className="btn" onClick={() => go("go")} disabled={busy !== null}>{busy === "go" ? "Convening…" : "Yes, send it to the AI Council"}</button>
            )}
          </div>
        ) : (
          <p className="dim">Waiting for {p.ownerName} to decide.</p>
        )}
      </div>
    </section>
  );
}
