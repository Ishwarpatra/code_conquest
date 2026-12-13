import { useState } from "react";
import { messageFrom } from "../../api/errors";
import type { Project } from "../../api/types";
import { Notice } from "../../components/ui";
import { href } from "../../router";
import { useSession } from "../../session/Session";

/**
 * The student's switch for their public evidence page. Off by default: nothing
 * is visible without sign-in until the student turns it on, and turning it off
 * (or uploading a new version) makes the old link stop working at once.
 */
export function ShareCard({ project, onChange }: { project: Project; onChange: (p: Project) => void }) {
  const { api } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const shared = project.share && project.share.version === project.version ? project.share : null;
  const link = shared ? `${window.location.origin}${window.location.pathname}${href.evidence(shared.token)}` : "";

  async function run(action: () => Promise<Project>) {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      onChange(await action());
    } catch (e) {
      setError(messageFrom(e));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setError("Couldn't copy automatically. Select the link and copy it.");
    }
  }

  return (
    <section className="card no-print" aria-labelledby="share-h">
      <h3 id="share-h" className="card-title">Share your verified evidence</h3>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {shared ? (
        <>
          <p>
            Anyone with this link can see your score, who signed it off, what the AI found and the fingerprint of your file. They
            cannot see your code, mentor comments or your answers.
          </p>
          <div className="field-row">
            <input className="input mono" readOnly value={link} aria-label="Public evidence link" onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn btn-sm" onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
          </div>
          <div className="row-actions">
            <a className="btn btn-ghost btn-sm" href={href.evidence(shared.token)} target="_blank" rel="noopener noreferrer">Preview as a recruiter</a>
            <button type="button" className="btn btn-ghost danger btn-sm" disabled={busy} onClick={() => run(() => api.unshare(project.id))}>
              Switch off
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            Your project is signed off. You can publish a read-only page that a recruiter or mentor can open without signing in.
            It stays private until you switch it on, and you can switch it off at any time.
          </p>
          <div className="row-actions">
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => run(() => api.share(project.id))}>
              {busy ? "Working…" : "Create public evidence page"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
