import type { UserProfile } from "../api/types";
import { Notice } from "../components/ui";
import { ROLE } from "../status";

export function DemoPicker({ users, onPick, notice }: { users: UserProfile[]; onPick: (id: string) => void; notice?: string | undefined }) {
  const groups: { title: string; hint: string; users: UserProfile[] }[] = [
    { title: "Project teams", hint: "Upload a project, answer the AI Judge, apply fixes.", users: users.filter((u) => u.role === "team") },
    { title: "Reviewers", hint: "Read everything, and can add or dismiss findings.", users: users.filter((u) => u.role === "reviewer") },
    { title: "Admin", hint: "Manages roles.", users: users.filter((u) => u.role === "admin") },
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
