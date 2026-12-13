import { useCallback, useEffect, useRef } from "react";
import type { Project } from "../api/types";
import { BandPill, StatusPill } from "../components/StatusPill";
import { Notice, Spinner } from "../components/ui";
import { UploadForm } from "../components/UploadForm";
import { timeAgo } from "../format";
import { useLoad } from "../hooks/useLoad";
import { clearUploadPending, isUploadPending } from "../pendingUpload";
import { href, TABS, type Tab } from "../router";
import { useSession } from "../session/Session";
import { MILESTONES, milestoneIndex } from "../status";
import { InsightsTab } from "./project/InsightsTab";
import { JudgeTab } from "./project/JudgeTab";
import { ReportTab } from "./project/ReportTab";
import { ReviewTab } from "./project/ReviewTab";

const TAB_LABEL: Record<Tab, string> = { insights: "AI Insights", judge: "AI Judge", review: "Review board", report: "Report" };
export function ProjectPage({ id, tab }: { id: string; tab: Tab }) {
  const { api, user } = useSession();
  const load = useCallback((signal: AbortSignal) => api.getProject(id, signal), [api, id]);
  const pollWhileChanging = useCallback((p: Project) => {
    if (p.status !== "awaiting_upload") clearUploadPending(p.id);
    return p.status === "analysing" || (p.status === "awaiting_upload" && (Boolean(p.file) || isUploadPending(p.id)));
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
  const stageKey = p.status === "stage1" ? "1" : p.status === "stage2" ? "2" : p.status === "stage3" ? "3" : null;
  const awaitingMe =
    !!stageKey && p.assignments[stageKey].includes(user.id) && !p.reviews.some((r) => r.version === p.version && String(r.stage) === stageKey && r.reviewerId === user.id);
  const openQuestions = p.questions.filter((q) => q.version === p.version && !q.answer).length;
  const versionReviews = p.reviews.filter((r) => r.version === p.version);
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

      {p.status === "fixes_needed" ? (
        <>
          <Notice tone="warning" title="Stage 1: fixes requested">
            <ul className="fix-list">
              {versionReviews.filter((r) => r.decision === "fixes").flatMap((r) =>
                (r.fixes.length ? r.fixes : [r.comment]).map((f, i) => (
                  <li key={`${r.id}-${i}`}>{f} <span className="dim">— {r.reviewerName}</span></li>
                )),
              )}
            </ul>
            {isOwner ? "Apply the fixes and upload a new version. It will be analysed again and Stage 1 repeats." : null}
          </Notice>
          {isOwner ? upload("New version") : null}
        </>
      ) : null}

      {p.status === "rejected" ? (
        <>
          <Notice tone="error" title="Stage 2: rejected">
            {versionReviews.filter((r) => r.decision === "reject").map((r) => (
              <p key={r.id} className="quote">“{r.comment}” <span className="dim">— {r.reviewerName}, {r.reviewerTitle}</span></p>
            ))}
            {isOwner ? "You can submit a new version as a fresh review." : null}
          </Notice>
          {isOwner ? upload("Fresh review") : null}
        </>
      ) : null}

      {isOwner && openQuestions > 0 && tab !== "judge" ? (
        <Notice tone="info" title={`The AI Judge has ${openQuestions} question${openQuestions === 1 ? "" : "s"} for you`} action={<a className="btn btn-sm" href={href.project(p.id, "judge")}>Answer now</a>}>
          Stage 1 opens once every question is answered.
        </Notice>
      ) : null}
      {awaitingMe && tab !== "review" ? (
        <Notice tone="info" title={`Stage ${stageKey} is waiting for your decision`} action={<a className="btn btn-sm" href={href.project(p.id, "review")}>Review now</a>}>
          Every assigned reviewer must decide before the project moves on.
        </Notice>
      ) : null}

      <nav className="tabs" aria-label="Project sections">
        {TABS.map((t) => (
          <a key={t} href={href.project(p.id, t)} aria-current={t === tab ? "page" : undefined}>
            {TAB_LABEL[t]}
            {t === "judge" && openQuestions ? <span className="dot-badge" aria-label={`${openQuestions} open`}>{openQuestions}</span> : null}
            {t === "review" && awaitingMe ? <span className="dot-badge" aria-label="your turn">!</span> : null}
          </a>
        ))}
      </nav>

      <div className="tab-body">
        {tab === "insights" ? <InsightsTab project={p} onChange={state.set} /> : null}
        {tab === "judge" ? <JudgeTab project={p} onChange={state.set} /> : null}
        {tab === "review" ? <ReviewTab project={p} onChange={state.set} /> : null}
        {tab === "report" ? <ReportTab project={p} onChange={state.set} /> : null}
      </div>
    </div>
  );
}

function StageTracker({ project }: { project: Project }) {
  const at = milestoneIndex(project.status);
  const failed = project.status === "rejected" || project.status === "attention";
  const paused = project.status === "fixes_needed";
  return (
    <ol className="tracker" aria-label="Progress">
      {MILESTONES.map((m, i) => {
        const state = i < at || project.status === "scored" ? "done" : i === at ? (failed ? "failed" : paused ? "paused" : "current") : "todo";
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
