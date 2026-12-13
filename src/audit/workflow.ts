import { AuditError, conflict, forbidden, invalid } from "./errors";
import {
  LIMITS,
  STAGE_INFO,
  STAGES,
  type Decision,
  type Finding,
  type FindingCategory,
  type JudgeQuestion,
  type Insights,
  type Project,
  type ProjectStatus,
  type Ratings,
  type Review,
  type Severity,
  type Stage,
  type UploadedFile,
  type UserProfile,
} from "./model";
import { computeScore, isRatings } from "./scoring";

/**
 * Pure workflow rules. Each function takes the current project and returns
 * a new copy, or throws an AuditError naming the rule that was broken.
 * The API layer persists the result with optimistic locking.
 */

export interface Ctx {
  actor: UserProfile;
  now: string;
  newId: () => string;
}

const clone = <T>(value: T): T => structuredClone(value);

export function log(project: Project, ctx: Pick<Ctx, "actor" | "now">, action: string, detail: string): void {
  project.audit.push({ at: ctx.now, actorId: ctx.actor.id, actorName: ctx.actor.name, action, detail });
  if (project.audit.length > LIMITS.auditMax) project.audit.splice(0, project.audit.length - LIMITS.auditMax);
}

export function systemActor(now: string): UserProfile {
  return { id: "system", name: "Analysis pipeline", role: "admin", title: "", stages: [], createdAt: now, updatedAt: now };
}

export function stageOf(status: ProjectStatus): Stage | null {
  if (status === "stage1") return 1;
  if (status === "stage2") return 2;
  if (status === "stage3") return 3;
  return null;
}

export function canView(project: Project, user: UserProfile): boolean {
  return user.role !== "team" || project.ownerId === user.id;
}

export function assertCanView(project: Project, user: UserProfile): void {
  // Teams only ever learn that their own projects exist.
  if (!canView(project, user)) throw new AuditError(404, "not_found", "Project not found.");
}

function assertOwner(project: Project, user: UserProfile): void {
  if (project.ownerId !== user.id) throw forbidden("Only the project team can do this.");
}

function text(value: unknown, field: string, max: number, required = true): string {
  const v = typeof value === "string" ? value.trim() : "";
  if (required && !v) throw invalid(`${field} is required.`);
  if (v.length > max) throw invalid(`${field} must be ${max} characters or fewer.`);
  return v;
}

/** Reviewers eligible for each stage by default; the owner never reviews their own project. */
export function defaultAssignments(users: UserProfile[], ownerId: string): Project["assignments"] {
  const pick = (stage: Stage) =>
    users.filter((u) => u.role !== "team" && u.id !== ownerId && u.stages.includes(stage)).map((u) => u.id);
  return { "1": pick(1), "2": pick(2), "3": pick(3) };
}

export function createProject(
  ctx: Ctx,
  input: { name: unknown; description: unknown },
  assignments: Project["assignments"],
): Project {
  for (const stage of STAGES) {
    if (assignments[String(stage) as "1"].length === 0) {
      throw conflict("reviewers_required", `Assign at least one reviewer to Stage ${stage} before creating a project.`);
    }
  }
  const name = text(input.name, "Project name", LIMITS.nameMax);
  const description = text(input.description, "Description", LIMITS.descriptionMax);
  const project: Project = {
    id: ctx.newId(),
    name,
    description,
    ownerId: ctx.actor.id,
    ownerName: ctx.actor.name,
    version: 1,
    status: "awaiting_upload",
    progress: 0,
    progressLabel: "Waiting for upload",
    assignments,
    findings: [],
    questions: [],
    reviews: [],
    audit: [],
    createdAt: ctx.now,
    updatedAt: ctx.now,
    rev: 0,
  };
  log(project, ctx, "created", `Project "${name}" created.`);
  return project;
}

const REUPLOAD_FROM: ProjectStatus[] = ["awaiting_upload", "fixes_needed", "rejected", "attention"];

/**
 * Starts a new version: after Stage 1 fixes, after a rejection (a fresh
 * review), or after a failed analysis. Earlier reviews stay in the history.
 */
export function startVersion(current: Project, ctx: Ctx, uploadKey: string, bumpVersion: boolean): Project {
  assertOwner(current, ctx.actor);
  if (!REUPLOAD_FROM.includes(current.status)) {
    throw conflict("upload_not_allowed", "A new version can be uploaded only before analysis, after fixes are requested, after a rejection, or after a failed analysis.");
  }
  const p = clone(current);
  if (bumpVersion) p.version += 1;
  p.status = "awaiting_upload";
  p.progress = 0;
  p.progressLabel = "Waiting for upload";
  p.pendingUploadKey = uploadKey;
  delete p.failure;
  delete p.score;
  // A new upload is a new piece of work: any public link to the signed-off one stops working.
  delete p.share;
  if (bumpVersion) log(p, ctx, "new_version", `Version ${p.version} started.`);
  return p;
}

/** Records the SHA-256 of the uploaded bytes, so the evidence page can be checked against the real file. */
export function recordFileHash(current: Project, version: number, sha256: string): Project | null {
  if (current.version !== version || !current.file) return null;
  const p = clone(current);
  p.file = { ...p.file!, sha256 };
  return p;
}

/**
 * The student switches on a public evidence page. It is allowed only after
 * every review stage has signed off, and it is tied to that version.
 */
export function enableShare(current: Project, ctx: Ctx): Project {
  assertOwner(current, ctx.actor);
  if (current.status !== "scored" || !current.score) {
    throw conflict("share_not_ready", "An evidence page can be shared only after all three review stages have signed off.");
  }
  if (current.share?.version === current.version) return clone(current);
  const p = clone(current);
  const secret = `${ctx.newId()}${ctx.newId()}`.replace(/-/g, "");
  p.share = { token: `${p.id}.${secret}`, version: p.version, sharedAt: ctx.now };
  log(p, ctx, "shared", `Public evidence page switched on for version ${p.version}.`);
  return p;
}

export function disableShare(current: Project, ctx: Ctx): Project {
  assertOwner(current, ctx.actor);
  if (!current.share) return clone(current);
  const p = clone(current);
  delete p.share;
  log(p, ctx, "unshared", "Public evidence page switched off.");
  return p;
}

/** Called by the pipeline when a file lands in storage. Returns null if the upload is stale. */
export function beginAnalysis(current: Project, file: UploadedFile, now: string): Project | null {
  if (current.status !== "awaiting_upload" || current.pendingUploadKey !== file.key) return null;
  const p = clone(current);
  p.file = file;
  delete p.pendingUploadKey;
  p.status = "analysing";
  p.progress = 5;
  p.progressLabel = "Upload received";
  log(p, { actor: systemActor(now), now }, "uploaded", `Version ${p.version}: ${file.name} (${file.size} bytes) uploaded.`);
  return p;
}

export function setProgress(current: Project, version: number, progress: number, label: string): Project | null {
  if (current.version !== version || current.status !== "analysing") return null;
  const p = clone(current);
  p.progress = Math.max(p.progress, Math.min(99, progress));
  p.progressLabel = label;
  return p;
}

export interface AnalysisOutput {
  insights: Omit<Insights, "version">;
  findings: Omit<Finding, "id" | "version" | "status">[];
  questions: { category: JudgeQuestion["category"]; question: string }[];
}

export function completeAnalysis(current: Project, version: number, out: AnalysisOutput, now: string, newId: () => string): Project | null {
  if (current.version !== version || current.status !== "analysing") return null;
  const p = clone(current);
  p.insights = { ...out.insights, version };
  // Keep reviewer-added findings from earlier versions visible; replace machine findings for this version.
  p.findings = p.findings.filter((f) => f.version !== version);
  for (const f of out.findings.slice(0, LIMITS.findingsMax)) p.findings.push({ ...f, id: newId(), version, status: "open" });
  p.questions = p.questions.filter((q) => q.version !== version);
  for (const q of out.questions.slice(0, 3)) p.questions.push({ id: newId(), version, category: q.category, question: q.question });
  p.progress = 100;
  p.progressLabel = "Analysis complete";
  p.status = p.questions.some((q) => q.version === version) ? "questions" : "stage1";
  log(p, { actor: systemActor(now), now }, "analysed", `Version ${version}: ${out.findings.length} findings, ${out.questions.length} questions.`);
  return p;
}

export function failAnalysis(current: Project, version: number, reason: string, now: string): Project | null {
  if (current.version !== version || (current.status !== "analysing" && current.status !== "awaiting_upload")) return null;
  const p = clone(current);
  p.status = "attention";
  p.failure = reason.slice(0, 500);
  p.progressLabel = "Analysis needs attention";
  log(p, { actor: systemActor(now), now }, "analysis_failed", p.failure);
  return p;
}

export function answerQuestions(current: Project, ctx: Ctx, answers: unknown): Project {
  assertOwner(current, ctx.actor);
  if (current.status !== "questions" && current.status !== "stage1") {
    throw conflict("answers_closed", "Answers can be given while the AI Judge's questions are open.");
  }
  if (!Array.isArray(answers) || answers.length === 0) throw invalid("Send at least one answer.");
  const p = clone(current);
  let count = 0;
  for (const raw of answers) {
    const a = raw as { questionId?: unknown; answer?: unknown };
    const q = p.questions.find((x) => x.id === a.questionId && x.version === p.version);
    if (!q) throw invalid("An answer refers to a question that is not open.");
    q.answer = text(a.answer, "Answer", LIMITS.answerMax);
    q.answeredAt = ctx.now;
    count += 1;
  }
  log(p, ctx, "answered", `${count} answer${count === 1 ? "" : "s"} submitted.`);
  const open = p.questions.filter((q) => q.version === p.version && !q.answer);
  if (p.status === "questions" && open.length === 0) {
    p.status = "stage1";
    log(p, ctx, "stage_opened", "Stage 1 (Fix) opened.");
  }
  return p;
}

const STAGE_DECISIONS: Record<Stage, Decision[]> = { 1: ["pass", "fixes"], 2: ["accept", "reject"], 3: ["score"] };

export function submitReview(current: Project, ctx: Ctx, input: Record<string, unknown>): Project {
  const stage = Number(input.stage) as Stage;
  if (!STAGES.includes(stage)) throw invalid("Stage must be 1, 2 or 3.");
  const actor = ctx.actor;
  if (actor.role === "team") throw forbidden("Only reviewers can record stage decisions.");
  if (current.ownerId === actor.id) throw forbidden("Reviewers cannot review their own project.");

  const open = stageOf(current.status);
  if (open !== stage) {
    throw conflict("stage_not_open", open ? `Stage ${open} is open, not Stage ${stage}.` : `Stage ${stage} is not open for this project.`);
  }
  if (!current.assignments[String(stage) as "1"].includes(actor.id)) {
    throw forbidden(`You are not assigned to Stage ${stage} for this project.`);
  }
  if (current.reviews.some((r) => r.version === current.version && r.stage === stage && r.reviewerId === actor.id)) {
    throw conflict("already_reviewed", "You have already recorded a decision for this stage.");
  }

  const decision = input.decision as Decision;
  if (!STAGE_DECISIONS[stage].includes(decision)) {
    throw invalid(`Stage ${stage} decisions are: ${STAGE_DECISIONS[stage].join(", ")}.`);
  }
  const comment = text(input.comment, "Comment", LIMITS.commentMax, false);
  const fixes = Array.isArray(input.fixes)
    ? input.fixes.map((f) => text(f, "Fix", 400, false)).filter(Boolean).slice(0, LIMITS.fixesMax)
    : [];
  if (decision === "fixes" && fixes.length === 0 && !comment) throw invalid("List at least one fix, or explain what needs fixing.");
  if (decision === "reject" && !comment) throw new AuditError(400, "reason_required", "A rejection needs a written reason.");

  let ratings: Ratings | undefined;
  if (stage === 3) {
    if (!isRatings(input.ratings)) throw invalid("Rate every criterion with a whole number from 0 to 10.");
    ratings = input.ratings;
  }

  const checklist: Record<string, boolean> = {};
  const raw = (input.checklist ?? {}) as Record<string, unknown>;
  for (const item of STAGE_INFO[stage].checklist) checklist[item.id] = raw[item.id] === true;
  if (["pass", "accept", "score"].includes(decision) && STAGE_INFO[stage].checklist.some((item) => !checklist[item.id])) {
    throw new AuditError(400, "checklist_incomplete", `Confirm every Stage ${stage} checklist item before recording this decision.`);
  }

  const p = clone(current);
  const review: Review = {
    id: ctx.newId(),
    version: p.version,
    stage,
    reviewerId: actor.id,
    reviewerName: actor.name,
    reviewerTitle: actor.title,
    decision,
    comment,
    fixes,
    checklist,
    ...(ratings ? { ratings } : {}),
    createdAt: ctx.now,
  };
  p.reviews.push(review);
  if (p.reviews.length > LIMITS.reviewsMax) p.reviews.splice(0, p.reviews.length - LIMITS.reviewsMax);
  log(p, ctx, "decision", `Stage ${stage}: ${decision}${comment ? ` — ${comment.slice(0, 160)}` : ""}`);

  advance(p, ctx, stage);
  return p;
}

/** Moves the project on once every assigned reviewer has decided. */
function advance(p: Project, ctx: Ctx, stage: Stage): void {
  const current = p.reviews.filter((r) => r.version === p.version && r.stage === stage);
  const assigned = p.assignments[String(stage) as "1"];
  const allIn = assigned.length > 0 && assigned.every((id) => current.some((r) => r.reviewerId === id));

  if (stage === 1) {
    if (current.some((r) => r.decision === "fixes")) {
      p.status = "fixes_needed";
      log(p, ctx, "fixes_needed", "Stage 1: fixes requested. The team must upload a new version.");
    } else if (allIn) {
      p.status = "stage2";
      log(p, ctx, "stage_opened", "Stage 1 passed. Stage 2 (Decide) opened.");
    }
  } else if (stage === 2) {
    if (current.some((r) => r.decision === "reject")) {
      p.status = "rejected";
      log(p, ctx, "rejected", "Stage 2: rejected. The team may submit a new version as a fresh review.");
    } else if (allIn) {
      p.status = "stage3";
      log(p, ctx, "stage_opened", "Stage 2 accepted. Stage 3 (Full review) opened.");
    }
  } else if (allIn) {
    p.score = computeScore(current.map((r) => r.ratings!), p.version, ctx.now);
    p.status = "scored";
    log(p, ctx, "scored", `Approval score ${p.score.total}/100 (${p.score.band.replace("_", " ")}).`);
  }
}

export function setAssignments(current: Project, ctx: Ctx, input: unknown, users: UserProfile[]): Project {
  if (ctx.actor.role !== "admin") throw forbidden("Only an admin can assign reviewers.");
  const raw = (input ?? {}) as Record<string, unknown>;
  const p = clone(current);
  for (const stage of STAGES) {
    const key = String(stage) as "1";
    const ids = raw[key];
    if (ids === undefined) continue;
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string")) throw invalid(`Stage ${stage} must be a list of user IDs.`);
    const unique = [...new Set(ids as string[])];
    if (unique.length === 0) throw invalid(`Stage ${stage} must have at least one reviewer.`);
    for (const id of unique) {
      const user = users.find((u) => u.id === id);
      if (!user || user.role === "team") throw invalid(`${id} is not a reviewer.`);
      if (id === p.ownerId) throw invalid("The project owner cannot review their own project.");
    }
    p.assignments[key] = unique;
  }
  log(p, ctx, "assignments", STAGES.map((s) => `Stage ${s}: ${p.assignments[String(s) as "1"].length} reviewer(s)`).join("; "));
  // If the open stage now has everyone it needs, move on.
  const open = stageOf(p.status);
  if (open) advance(p, ctx, open);
  return p;
}

export function addFinding(current: Project, ctx: Ctx, input: Record<string, unknown>): Project {
  if (ctx.actor.role === "team") throw forbidden("Only reviewers can add findings.");
  const severity = input.severity as Severity;
  const category = input.category as FindingCategory;
  if (!["high", "medium", "low"].includes(severity)) throw invalid("Severity must be high, medium or low.");
  if (!["feasibility", "value", "validity", "privacy", "ethics", "quality"].includes(category)) throw invalid("Unknown category.");
  const p = clone(current);
  if (p.findings.length >= LIMITS.findingsMax + 40) throw conflict("too_many_findings", "This project has too many findings.");
  const finding: Finding = {
    id: ctx.newId(),
    version: p.version,
    title: text(input.title, "Title", 200),
    severity,
    category,
    evidence: { file: text(input.file, "File", 300, false) || "(reviewer note)" },
    fix: text(input.fix, "Suggested fix", 600, false),
    source: "reviewer",
    status: "open",
    addedBy: ctx.actor.name,
  };
  p.findings.push(finding);
  log(p, ctx, "finding_added", `Added finding: ${finding.title}`);
  return p;
}

export function updateFinding(current: Project, ctx: Ctx, findingId: string, input: Record<string, unknown>): Project {
  if (ctx.actor.role === "team") throw forbidden("Only reviewers can override findings.");
  const p = clone(current);
  const f = p.findings.find((x) => x.id === findingId);
  if (!f) throw new AuditError(404, "not_found", "Finding not found.");
  if (input.status === "dismissed") {
    f.status = "dismissed";
    f.dismissedBy = ctx.actor.name;
    f.dismissReason = text(input.reason, "Reason", 400);
    log(p, ctx, "override", `Dismissed ${f.source} finding "${f.title}": ${f.dismissReason}`);
  } else if (input.status === "open") {
    f.status = "open";
    delete f.dismissedBy;
    delete f.dismissReason;
    log(p, ctx, "override", `Restored finding "${f.title}".`);
  } else {
    throw invalid('Status must be "dismissed" or "open".');
  }
  return p;
}
