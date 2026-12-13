import { useId, useRef, useState, type DragEvent, type FormEvent } from "react";
import { uploadFile } from "../api/client";
import { ApiError, messageFrom } from "../api/errors";
import { href, navigate } from "../router";
import { markUploadPending } from "../pendingUpload";
import { useSession } from "../session/Session";
import { ACCEPTED_UPLOADS, checkDescription, checkProjectName, checkUpload } from "../validation";
import { Notice } from "./ui";

/**
 * New project (name, description, file) or a new version of an existing one
 * (file only). The file goes straight to storage with a short-lived link.
 */
export function UploadForm({ projectId, onUploaded }: { projectId?: string; onUploaded?: () => void }) {
  const { api, config } = useSession();
  const id = useId();
  const isVersion = Boolean(projectId);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [humanReview, setHumanReview] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [phase, setPhase] = useState<"idle" | "creating" | "uploading">("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const nameError = attempted && !isVersion ? checkProjectName(name) : null;
  const descError = attempted && !isVersion ? checkDescription(description) : null;
  const fileError = attempted ? checkUpload(file, config.maxUploadBytes) : null;
  const busy = phase !== "idle";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setAttempted(true);
    setError(null);
    if ((!isVersion && (checkProjectName(name) || checkDescription(description))) || checkUpload(file, config.maxUploadBytes)) return;
    setPhase("creating");
    setProgress(0);
    try {
      const meta = { fileName: file!.name, fileSize: file!.size };
      const created = isVersion
        ? await api.newVersion(projectId!, meta)
        : await api.createProject({ name: name.trim(), description: description.trim(), humanReview, ...meta });
      setPhase("uploading");
      await uploadFile(created.upload, file!, setProgress);
      setPhase("idle");
      if (onUploaded) onUploaded();
      else {
        markUploadPending(created.project.id);
        navigate(href.project(created.project.id));
      }
    } catch (err) {
      setPhase("idle");
      setError(err instanceof ApiError && err.code === "upload_failed" ? "The upload was refused by storage. Check the file and try again." : messageFrom(err));
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files[0];
    if (dropped) setFile(dropped);
  }

  const maxMb = Math.round(config.maxUploadBytes / 1048576);

  return (
    <form className="card form-card upload-form" onSubmit={submit} noValidate aria-busy={busy}>
      <h2 className="card-title">{isVersion ? "Upload a new version" : "Submit a project"}</h2>
      {!isVersion ? (
        <>
          <div className="field">
            <label className="field-label" htmlFor={`${id}-name`}>Project name</label>
            <input id={`${id}-name`} className="input" value={name} onChange={(e) => setName(e.target.value)} readOnly={busy}
              aria-invalid={nameError ? true : undefined} aria-describedby={nameError ? `${id}-name-err` : undefined} />
            {nameError ? <p id={`${id}-name-err`} className="field-error">{nameError}</p> : null}
          </div>
          <div className="field">
            <label className="field-label" htmlFor={`${id}-desc`}>What does it do, and for whom?</label>
            <textarea id={`${id}-desc`} className="input textarea" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} readOnly={busy}
              aria-invalid={descError ? true : undefined} aria-describedby={`${id}-desc-hint${descError ? ` ${id}-desc-err` : ""}`} />
            <p id={`${id}-desc-hint`} className="hint">Include your claims: data used, accuracy, who benefits. The AI Judge checks them against the code.</p>
            {descError ? <p id={`${id}-desc-err`} className="field-error">{descError}</p> : null}
          </div>
          <label className="check">
            <input type="checkbox" checked={humanReview} onChange={(e) => setHumanReview(e.target.checked)} disabled={busy} />
            <span>
              Ask a human reviewer to accept the result
              <span className="hint"> After the AI Judge and AI Council score it, the project waits until a reviewer accepts it or sends it back.</span>
            </span>
          </label>
        </>
      ) : null}

      <div className="field">
        <span className="field-label" id={`${id}-file-label`}>Project files</span>
        <label
          className={`dropzone${dragging ? " dragging" : ""}${fileError ? " invalid" : ""}`}
          htmlFor={`${id}-file`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <span className="dz-mark" aria-hidden="true" />
          {file ? (
            <span><strong>{file.name}</strong> <span className="dim">· {(file.size / 1024).toFixed(file.size > 102400 ? 0 : 1)} KB · choose another</span></span>
          ) : (
            <span><strong>Drop a file here</strong> <span className="dim">or browse</span></span>
          )}
          <span className="hint">.zip, .tar.gz, .ipynb or a source file, up to {maxMb} MB. Leave datasets and model weights out.</span>
        </label>
        <input
          ref={fileInput}
          id={`${id}-file`}
          className="sr-only"
          type="file"
          accept={ACCEPTED_UPLOADS.join(",")}
          aria-labelledby={`${id}-file-label`}
          aria-invalid={fileError ? true : undefined}
          aria-describedby={fileError ? `${id}-file-err` : undefined}
          disabled={busy}
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        {fileError ? <p id={`${id}-file-err`} className="field-error">{fileError}</p> : null}
      </div>

      {error ? <Notice tone="error">{error}</Notice> : null}

      {phase !== "idle" ? (
        <div className="upload-progress" role="status">
          <div className="bar" aria-hidden="true"><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>
          <span className="hint">{phase === "creating" ? "Preparing a secure upload link…" : `Uploading… ${Math.round(progress * 100)}%`}</span>
        </div>
      ) : null}

      <button type="submit" className="btn btn-block" disabled={busy}>
        {busy ? "Uploading…" : isVersion ? "Upload new version" : "Upload and analyse"}
      </button>
    </form>
  );
}
