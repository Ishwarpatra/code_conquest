import { useCallback, useEffect, useRef, useState } from "react";
import { messageFrom } from "../api/errors";
import type { Project } from "../api/types";
import { BandPill, StatusPill } from "../components/StatusPill";
import { Notice, Spinner } from "../components/ui";
import { UploadForm } from "../components/UploadForm";
import { timeAgo } from "../format";
import { useLoad } from "../hooks/useLoad";
import { clearUploadPending, isUploadPending } from "../pendingUpload";
import { href, TABS, type Tab } from "../router";
import { useSession } from "../session/Session";
import { aiWorking, MILESTONES, milestoneIndex } from "../status";
import { CouncilTab } from "./project/CouncilTab";
import { HumanGate } from "./project/HumanGate";
import { InsightsTab } from "./project/InsightsTab";
import { JudgeTab } from "./project/JudgeTab";
import { ReportTab } from "./project/ReportTab";

const TAB_LABEL: Record<Tab, string> = { insights: "AI Insights", judge: "AI Judge", council: "AI Council", report: "Report" };
export function ProjectPage({ id, tab }: { id: string; tab: Tab }) {
  const { api, user } = useSession();
  const load = useCallback((signal: AbortSignal) => api.getProject(id, signal), [api, id]);
  const pollWhileChanging = useCallback((p: Project) => {
    if (p.status !== "awaiting_upload") clearUploadPending(p.id);
    return (
      p.status === "analysing" ||
      (p.status === "awaiting_upload" && (Boolean(p.file) || isUploadPending(p.id))) ||
      (aiWorking(p.status) && !p.aiError) ||
      p.findings.some((f) => f.suggestion?.status === "working")
    );
  }, []);
  const state = useLoad(load, pollWhileChanging, 2000);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const p = state.data;

  useEffect(() => {
    if (p) headingRef.current?.focus();
    // Focus the title once, when the project first loads.
  }, [Boolean(p)]);

  if (state.error && !p) {
    return (
      <Notice
        tone="error"
        title={state.error.isNotFound ? "Project not found" : "Couldn't load the project"}
        action={<a className="btn btn-sm" href={href.dashboard()}>Back to dashboard</a>}
      >
        {state.error.isNotFound ? "It doesn't exist, or you don't have access to it." : state.error.message}
      </Notice>
    );
  }
  if (!p) {
    return (
      <div className="center-stage">
        <Spinner label="Loading project…" />
      </div>
    );
  }

  const isOwner = p.ownerId === user.id;
  // Only counts once the judge is actually asking; before that the owner has not chosen to continue.
  const openQuestions = p.status === "questions" ? p.questions.filter((q) => q.version === p.version && !q.answer).length : 0;
  const openCouncilQuestions = p.council?.version === p.version ? p.council.questions.filter((q) => !q.answer).length : 0;
  const upload = (title: string) => (
    <div className="banner-upload">
      <UploadForm projectId={p.id} onUploaded={state.reload} />
      <span className="sr-only">{title}</span>
    </div>
  );

  return (
    <div className="workspace project">
      <div className="project-head">
        <a className="back" href={href.dashboard()}>← Dashboard</a>
        <div className="project-title-row">
          <h1 ref={headingRef} tabIndex={-1} className="project-title">{p.name}</h1>
          {p.score ? <BandPill band={p.score.band} total={p.score.total} /> : <StatusPill status={p.status} />}
        </div>
        <p className="dim meta">
          {p.ownerName} · version {p.version}
          {p.file ? ` · ${p.file.name}` : ""} · updated {timeAgo(p.updatedAt)}
        </p>
        <StageTracker project={p} />
      </div>

      {state.error ? <Notice tone="warning">Showing the last loaded copy. {state.error.message}</Notice> : null}

      {p.status === "analysing" || (p.status === "awaiting_upload" && p.file) ? (
        <div className="card analysing" role="status" aria-live="polite">
          <div className="analysing-head">
            <Spinner />
            <strong>{p.progressLabel}</strong>
            <span className="pct">{p.progress}%</span>
          </div>
          <div className="bar" aria-hidden="true"><span style={{ width: `${p.progress}%` }} /></div>
          <p className="hint">Files are read as text and never run. Secrets and personal data are masked before the model sees anything.</p>
        </div>
      ) : null}

      {p.status === "awaiting_upload" && !p.file ? (
        isOwner ? (
          <>
            <Notice tone="info" title="Waiting for the file">The project exists but no file has arrived. Upload it here.</Notice>
            {upload("Upload")}
          </>
        ) : (
          <Notice tone="info">Waiting for the team to upload their files.</Notice>
        )
      ) : null}

      {p.status === "attention" ? (
        <>
          <Notice tone="error" title="Analysis couldn't finish">{p.failure ?? "Something went wrong during analysis."}</Notice>
          {isOwner ? upload("Re-upload") : null}
        </>
      ) : null}

      {p.aiError && aiWorking(p.status) ? <AiErrorNotice project={p} isOwner={isOwner} onChange={state.set} /> : null}

      {p.status === "awaiting_human" ? <HumanGate project={p} onChange={state.set} /> : null}

      {p.status === "rejected" && p.humanDecision?.decision === "rejected" && p.humanDecision.version === p.version ? (
        <Notice tone="error" title={`Sent back by ${p.humanDecision.reviewerName}`}>
          {p.humanDecision.comment}
          {isOwner ? " Fix it and upload a new version." : ""}
        </Notice>
      ) : p.status === "rejected" && tab !== "judge" ? (
        <Notice tone="error" title="The AI Judge rejected this version" action={<a className="btn btn-sm" href={href.project(p.id, "judge")}>See why</a>}>
          {p.verdict?.summary ?? ""}
          {isOwner ? " Fix the reasons and upload a new version." : ""}
        </Notice>
      ) : null}

      {isOwner && p.status === "insights" && tab !== "insights" ? (
        <Notice tone="info" title="AI Insights are ready" action={<a className="btn btn-sm" href={href.project(p.id, "insights")}>Review now</a>}>
          Look over the findings, then choose whether to continue to the AI Judge.
        </Notice>
      ) : null}
      {isOwner && openQuestions > 0 && tab !== "judge" ? (
        <Notice tone="info" title={`The AI Judge has ${openQuestions} question${openQuestions === 1 ? "" : "s"} for you`} action={<a className="btn btn-sm" href={href.project(p.id, "judge")}>Answer now</a>}>
          The judge decides once every question is answered.
        </Notice>
      ) : null}
      {isOwner && p.status === "judge_approved" && tab !== "judge" ? (
        <Notice tone="success" title="Approved by the AI Judge" action={<a className="btn btn-sm" href={href.project(p.id, "judge")}>Choose what's next</a>}>
          {p.council?.plan.tier === "fast" ? "A council isn't needed for this project. You can finish now." : "Send it to the AI Council when you're ready."}
        </Notice>
      ) : null}
      {isOwner && openCouncilQuestions > 0 && tab !== "council" ? (
        <Notice tone="info" title={`The AI Council has ${openCouncilQuestions} question${openCouncilQuestions === 1 ? "" : "s"} for you`} action={<a className="btn btn-sm" href={href.project(p.id, "council")}>Answer now</a>}>
          The debate starts once every question is answered.
        </Notice>
      ) : null}

      <nav className="tabs" aria-label="Project sections">
        {TABS.map((t) => (
          <a key={t} href={href.project(p.id, t)} aria-current={t === tab ? "page" : undefined}>
            {TAB_LABEL[t]}
            {t === "judge" && openQuestions ? <span className="dot-badge" aria-label={`${openQuestions} open`}>{openQuestions}</span> : null}
            {t === "council" && openCouncilQuestions ? <span className="dot-badge" aria-label={`${openCouncilQuestions} open`}>{openCouncilQuestions}</span> : null}
          </a>
        ))}
      </nav>

      <div className="tab-body">
        {tab === "insights" ? <InsightsTab project={p} onChange={state.set} reload={state.reload} /> : null}
        {tab === "judge" ? <JudgeTab project={p} onChange={state.set} reload={state.reload} /> : null}
        {tab === "council" ? <CouncilTab project={p} onChange={state.set} /> : null}
        {tab === "report" ? <ReportTab project={p} onChange={state.set} /> : null}
      </div>
    </div>
  );
}

function StageTracker({ project }: { project: Project }) {
  const at = milestoneIndex(project.status);
  const failed = project.status === "rejected" || project.status === "attention";
  return (
    <ol className="tracker" aria-label="Progress">
      {MILESTONES.map((m, i) => {
        const state = i < at || project.status === "scored" ? "done" : i === at ? (failed ? "failed" : "current") : "todo";
        return (
          <li key={m.id} className={`tracker-step ${state}`} aria-current={i === at ? "step" : undefined}>
            <span className="tracker-mark" aria-hidden="true" />
            <span className="tracker-label">{m.label}</span>
            <span className="sr-only"> ({state})</span>
          </li>
        );
      })}
    </ol>
  );
}

/** A background AI step failed. The owner can run it again; nothing is lost. */
function AiErrorNotice({ project: p, isOwner, onChange }: { project: Project; isOwner: boolean; onChange: (p: Project) => void }) {
  const { api } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function retry() {
    setBusy(true);
    setError(null);
    try {
      onChange(await api.retry(p.id));
    } catch (e) {
      setError(messageFrom(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Notice
      tone="error"
      title="An AI step didn't finish"
      action={isOwner ? <button type="button" className="btn btn-sm" onClick={retry} disabled={busy}>{busy ? "Trying…" : "Try again"}</button> : undefined}
    >
      {p.aiError}
      {error ? <span className="field-error"> {error}</span> : null}
    </Notice>
  );
}
