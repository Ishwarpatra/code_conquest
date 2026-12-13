import { useCallback } from "react";
import type { ProjectSummary } from "../api/types";
import { BandPill, StatusPill } from "../components/StatusPill";
import { Notice, RefreshIcon, Spinner } from "../components/ui";
import { UploadForm } from "../components/UploadForm";
import { timeAgo } from "../format";
import { useLoad } from "../hooks/useLoad";
import { href } from "../router";
import { useSession } from "../session/Session";

export function Dashboard() {
  const { api, user } = useSession();
  const load = useCallback((signal: AbortSignal) => api.listProjects(signal), [api]);
  const projects = useLoad(load, (list) => list.some((p) => p.status === "analysing" || p.status === "awaiting_upload"), 3000);
  const list = projects.data ?? [];

  const intro =
    user.role === "team"
      ? { title: "Your projects", lede: "Upload a project to get AI Insights and fixes first, then take it through three mentor stages. Once it is signed off you can share a verified evidence page." }
      : user.role === "reviewer"
        ? { title: "Review queue", lede: "Projects waiting for your decision come first. Every assigned mentor must decide before a project moves on." }
        : { title: "All projects", lede: "Track every project and assign reviewers. Manage roles from the Admin page." };

  const mine = list.filter((p) => p.awaitingMe);
  const rest = list.filter((p) => !p.awaitingMe);

  const listPanel = (
    <div className="col-main">
      {user.role !== "team" ? (
        <ProjectList
          title="Waiting for your decision"
          projects={mine}
          state={projects}
          empty="Nothing is waiting for you right now."
        />
      ) : null}
      <ProjectList
        title={user.role === "team" ? "Projects" : "Everything else"}
        projects={user.role === "team" ? list : rest}
        state={projects}
        empty={user.role === "team" ? "No projects yet. Submit your first one." : "No other projects."}
        showOwner={user.role !== "team"}
      />
    </div>
  );

  return (
    <div className="workspace">
      <div className="intro">
        <p className="eyebrow">{user.role === "team" ? "Student" : user.title || "Mentor"}</p>
        <h1>{intro.title}</h1>
        <p className="lede">{intro.lede}</p>
      </div>
      {user.role === "team" || user.role === "admin" ? (
        <div className="layout">
          {listPanel}
          <div className="col-side">
            <UploadForm />
          </div>
        </div>
      ) : (
        listPanel
      )}
    </div>
  );
}

function ProjectList({
  title,
  projects,
  state,
  empty,
  showOwner = false,
}: {
  title: string;
  projects: ProjectSummary[];
  state: ReturnType<typeof useLoad<ProjectSummary[]>>;
  empty: string;
  showOwner?: boolean;
}) {
  const headingId = `list-${title.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <section className="card list-card" aria-labelledby={headingId}>
      <div className="list-head">
        <h2 id={headingId} className="list-title">
          {title}
          {state.data ? <span className="count">{projects.length}</span> : null}
        </h2>
        <button type="button" className="icon-btn" onClick={state.reload} aria-label={`Refresh ${title.toLowerCase()}`} title="Refresh">
          {state.loading && state.data ? <Spinner /> : <RefreshIcon />}
        </button>
      </div>
      {state.error ? (
        <Notice tone="error" title="Couldn't load projects" action={<button type="button" className="btn btn-sm" onClick={state.reload}>Try again</button>}>
          {state.error.message}
        </Notice>
      ) : null}
      {!state.data && state.loading ? (
        <ul className="rows" aria-busy="true" aria-label="Loading projects">
          {[0, 1].map((i) => (
            <li key={i} className="row skeleton" aria-hidden="true">
              <span className="tri" />
              <span className="sk-lines"><span className="sk-line" style={{ width: `${60 - i * 15}%` }} /><span className="sk-line short" /></span>
            </li>
          ))}
        </ul>
      ) : null}
      {state.data && projects.length === 0 ? <p className="empty-text pad">{empty}</p> : null}
      {projects.length > 0 ? (
        <ul className="rows">
          {projects.map((p) => (
            <li key={p.id} className="row">
              <span className="tri" aria-hidden="true" />
              <a className="row-open" href={href.project(p.id, p.awaitingMe ? "review" : "insights")}>
                <span className="row-title">{p.name}</span>
                <span className="row-meta">
                  {showOwner ? `${p.ownerName} · ` : ""}v{p.version} · updated {timeAgo(p.updatedAt)}
                  {p.highFindings ? <span className="sev-inline"> · {p.highFindings} high</span> : null}
                </span>
                {p.status === "analysing" ? (
                  <span className="mini-bar" role="progressbar" aria-label={`Analysis ${p.progress}%`} aria-valuenow={p.progress} aria-valuemin={0} aria-valuemax={100}>
                    <span style={{ width: `${p.progress}%` }} />
                  </span>
                ) : null}
              </a>
              <span className="row-side">
                {p.score ? <BandPill band={p.score.band} total={p.score.total} /> : <StatusPill status={p.status} />}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
