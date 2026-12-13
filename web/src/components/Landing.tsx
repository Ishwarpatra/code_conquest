import type { PlatformConfig, UserProfile } from "../api/types";
import { brand } from "../brand";
import { ROLE } from "../status";
import { AuthScreen } from "./AuthScreen";
import { Notice } from "./ui";

const STEPS = [
  ["Upload", "Notebooks, archives or source files. Code is read, never run."],
  ["AI Insights", "Amazon Bedrock summarises the project and lists risks, with file references and fixes."],
  ["AI Judge", "Compares the team's claims with the code and asks 2 or 3 pointed questions."],
  ["Three human stages", "Fix, then accept or reject, then a full review with a score out of 100."],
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
    <div className="landing">
      <section className="landing-copy" aria-labelledby="landing-title">
        <p className="eyebrow">{brand.tagline}</p>
        <h1 id="landing-title">Ship AI that has been checked.</h1>
        <p className="lede">
          {brand.appName} reviews the actual project files, questions the team where their claims and code disagree,
          and gives fixes first. Reviewers then take each project through three stages. AI assists; humans decide.
        </p>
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
      </section>

      <section aria-label="Sign in">
        {mode === "cognito" ? (
          <AuthScreen notice={notice} />
        ) : (
          <DemoPicker users={config.demoUsers} onPick={onPickDemo!} notice={notice} />
        )}
      </section>
    </div>
  );
}

function DemoPicker({ users, onPick, notice }: { users: UserProfile[]; onPick: (id: string) => void; notice?: string | undefined }) {
  const groups: { title: string; hint: string; users: UserProfile[] }[] = [
    { title: "Project teams", hint: "Upload a project, answer the AI Judge, apply fixes.", users: users.filter((u) => u.role === "team") },
    { title: "Reviewers", hint: "Each is assigned to one stage by default.", users: users.filter((u) => u.role === "reviewer") },
    { title: "Admin", hint: "Manages roles and assigns reviewers.", users: users.filter((u) => u.role === "admin") },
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
