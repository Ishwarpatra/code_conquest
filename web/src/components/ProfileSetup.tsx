import { useState, type FormEvent } from "react";
import { messageFrom } from "../api/errors";
import { useSession } from "../session/Session";
import { Notice } from "./ui";

/** First sign-in with Cognito: ask for the name reviewers will see. */
export function ProfileSetup() {
  const { api, setUser } = useSession();
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Enter your name.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setUser(await api.updateMe({ name: name.trim(), title: title.trim() }));
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="center-stage narrow">
      <form className="card form-card" onSubmit={submit} noValidate>
        <p className="eyebrow">Welcome</p>
        <h1 className="h2">Set up your profile</h1>
        <p className="hint">Reviewers and teams see this name on decisions and in the audit log. An admin sets your role.</p>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <div className="field">
          <label className="field-label" htmlFor="profile-name">Your name</label>
          <input id="profile-name" className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="profile-title">Job title (optional)</label>
          <input id="profile-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoComplete="organization-title" />
        </div>
        <button type="submit" className="btn btn-block" disabled={busy}>
          {busy ? "Saving…" : "Continue"}
        </button>
      </form>
    </div>
  );
}
