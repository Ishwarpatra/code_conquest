import type { PlatformConfig, UserProfile } from "../api/types";
import { brand } from "../brand";
import { ROLE } from "../status";
import { JudgeScene } from "../components/JudgeRobot";
import { HeroProof, ScrollProgress } from "../landing/Motion";
import "../landing/robots.css";
import { LandingSections } from "../landing/Sections";
import { AuthScreen } from "./AuthScreen";
import { Notice } from "./ui";

const STEPS = [
  ["Upload your work", "Notebooks, archives or source files. Code is read, never run."],
  ["AI Insights", "Amazon Bedrock summarises the project and lists risks, with file references and fixes."],
  ["AI Judge", "Compares what you claim with what the code does and asks 2 or 3 pointed questions."],
  ["Mentor sign-off", "Three human stages: fix, then accept or reject, then a full review with a score out of 100."],
  ["Share the proof", "Switch on a read-only evidence page. A recruiter can open it with no account."],
];

export function Landing({
  mode,
  config,
  onPickDemo,
  notice,
}: {
  mode: "demo" | "cognito";
  config: PlatformConfig;
  onPickDemo?: (id: string) => void;
  notice?: string | undefined;
}) {
  return (
    <>
    <ScrollProgress />
    <div className="landing" id="top">
      <section className="landing-copy" aria-labelledby="landing-title">
        <p className="eyebrow">{brand.tagline}</p>
        <div className="hero-head">
          <h1 id="landing-title">Real work, in a form others can trust.</h1>
          <div className="hero-judge" aria-hidden="true">
            <JudgeScene mood="idle" working />
          </div>
        </div>
        <p className="lede">
          Students can do real work but struggle to show it. {brand.appName} reads the actual project files, questions
          you where your claims and code disagree, and gives fixes first. Mentors then sign it off in three stages, and
          you share a page that shows who checked it and how. AI assists; mentors decide.
        </p>
        <HeroProof />
        <ol className="flow">
          {STEPS.map(([title, text], i) => (
            <li key={title}>
              <span className="flow-n" aria-hidden="true">{i + 1}</span>
              <span>
                <strong>{title}</strong>
                <span className="dim"> {text}</span>
              </span>
            </li>
          ))}
        </ol>
        <p className="landing-more">
          <a href="#how" onClick={(e) => { e.preventDefault(); document.getElementById("how")?.scrollIntoView({ behavior: "smooth" }); }}>
            See how it works ↓
          </a>
        </p>
      </section>

      <section aria-label="Sign in">
        {mode === "cognito" ? (
          <AuthScreen notice={notice} />
        ) : (
          <DemoPicker users={config.demoUsers} onPick={onPickDemo!} notice={notice} />
        )}
      </section>
    </div>
    <LandingSections />
    </>
  );
}

function DemoPicker({ users, onPick, notice }: { users: UserProfile[]; onPick: (id: string) => void; notice?: string | undefined }) {
  const groups: { title: string; hint: string; users: UserProfile[] }[] = [
    { title: "Students", hint: "Upload a project, answer the AI Judge, apply fixes, then share the evidence page.", users: users.filter((u) => u.role === "team") },
    { title: "Mentors", hint: "Each is assigned to one review stage by default.", users: users.filter((u) => u.role === "reviewer") },
    { title: "Admin", hint: "Manages roles and assigns mentors.", users: users.filter((u) => u.role === "admin") },
  ];
  return (
    <div className="card picker">
      <h2 className="auth-title">Choose a demo role</h2>
      <p className="hint">Demo mode: pick anyone to act as them. No password, so don't use real data.</p>
      {notice ? <Notice tone="info">{notice}</Notice> : null}
      {groups.map((g) =>
        g.users.length ? (
          <div key={g.title} className="picker-group">
            <h3 className="picker-title">{g.title}</h3>
            <p className="hint">{g.hint}</p>
            <ul className="picker-list">
              {g.users.map((u) => (
                <li key={u.id}>
                  <button type="button" className="picker-btn" onClick={() => onPick(u.id)}>
                    <span className="avatar" aria-hidden="true">{initials(u.name)}</span>
                    <span className="picker-who">
                      <strong>{u.name}</strong>
                      <span>{u.title || ROLE[u.role]}</span>
                    </span>
                    {u.stages.length ? <span className="pill pill-sm">Stage {u.stages.join(", ")}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null,
      )}
    </div>
  );
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}
