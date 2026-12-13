import type { DebateResult, DiscussResult, SuggestResult, VerdictResult } from "./analyzer";
import { planCouncil } from "./council";
import { AuditError, conflict, forbidden, invalid } from "./errors";
import {
  AI_WORKING,
  LIMITS,
  type AiTask,
  type Finding,
  type FindingCategory,
  type JudgeQuestion,
  type Insights,
  type Project,
  type ProjectStatus,
  type Severity,
  type UploadedFile,
  type UserProfile,
} from "./model";
import { computeScore } from "./scoring";

/**
 * Pure workflow rules. Each function takes the current project and returns
 * a new copy, or throws an AuditError naming the rule that was broken.
 * The API layer persists the result with optimistic locking.
 *
 * Flow: upload → AI Insights → (owner continues) → AI Judge asks, team answers,
 * judge decides → AI Council in three phases (discuss, ask the team, debate) → score.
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

/** Who is recorded in the audit log for work done by the platform itself. */
export function systemActor(now: string, name = "Analysis pipeline", id = "system"): UserProfile {
  return { id, name, role: "admin", title: "", createdAt: now, updatedAt: now };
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

/** Statuses where the team still needs to act (shown as "needs your action" on the dashboard). */
export const OWNER_ACTION: readonly ProjectStatus[] = ["insights", "questions", "judge_approved", "council_questions"];

/** The background AI step a project is waiting on, if any. */
export function pendingTask(p: Project): AiTask | null {
  if (p.aiError) return null;
  if (p.status === "judging") return { task: "verdict", projectId: p.id, version: p.version };
  if (p.status === "council_discuss") return { task: "council_discuss", projectId: p.id, version: p.version };
  if (p.status === "council_debate") return { task: "council_debate", projectId: p.id, version: p.version };
  return null;
}

export function createProject(ctx: Ctx, input: { name: unknown; description: unknown; humanReview?: unknown }): Project {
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
    humanReview: input.humanReview !== false,
    findings: [],
    questions: [],
    audit: [],
    createdAt: ctx.now,
    updatedAt: ctx.now,
    rev: 0,
  };
  log(project, ctx, "created", `Project "${name}" created.`);
  return project;
}

/** A new version can be uploaded before the judge starts, after a rejection, or after a failed analysis. */
const REUPLOAD_FROM: ProjectStatus[] = ["awaiting_upload", "insights", "rejected", "attention"];

/**
 * Starts a new version: after fixing the issues AI Insights listed, after a
 * rejection (a fresh review), or after a failed analysis.
 */
export function startVersion(current: Project, ctx: Ctx, uploadKey: string, bumpVersion: boolean): Project {
  assertOwner(current, ctx.actor);
  if (!REUPLOAD_FROM.includes(current.status)) {
    throw conflict("upload_not_allowed", "A new version can be uploaded only before the AI Judge starts, after a rejection, or after a failed analysis.");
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
  delete p.verdict;
  delete p.council;
  delete p.aiError;
  delete p.humanDecision;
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
    throw conflict("share_not_ready", "An evidence page can be shared only after the project is scored and, if a human review was asked for, accepted.");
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
  for (const q of out.questions.slice(0, 4)) p.questions.push({ id: newId(), version, category: q.category, question: q.question });
  p.progress = 100;
  p.progressLabel = "Analysis complete";
  // The owner reads the issues first, and decides when the AI Judge starts.
  p.status = "insights";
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

/* ------------------------------ AI Judge ------------------------------ */

/** The owner has read the AI Insights and sends the project to the AI Judge. */
export function continueToJudge(current: Project, ctx: Ctx): Project {
  assertOwner(current, ctx.actor);
  if (current.status !== "insights") throw conflict("not_ready", "The AI Judge starts after AI Insights are ready.");
  const p = clone(current);
  const open = p.questions.filter((q) => q.version === p.version && !q.answer);
  p.status = open.length ? "questions" : "judging";
  log(p, ctx, "judge_started", "Sent to the AI Judge.");
  return p;
}

export function answerQuestions(current: Project, ctx: Ctx, answers: unknown): Project {
  assertOwner(current, ctx.actor);
  if (current.status !== "questions") {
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
  if (open.length === 0) {
    p.status = "judging";
    log(p, ctx, "judging", "Every question answered. The AI Judge is deciding.");
  }
  return p;
}

export function completeVerdict(
  current: Project,
  version: number,
  result: VerdictResult,
  analyser: string,
  now: string,
  newId: () => string,
): Project | null {
  if (current.version !== version || current.status !== "judging") return null;
  const p = clone(current);
  const judge = systemActor(now, "AI Judge", "ai-judge");
  delete p.aiError;
  delete p.council;
  p.verdict = { version, decision: result.decision, summary: result.summary, reasons: result.reasons, ratings: result.ratings, analyser, decidedAt: now };
  if (result.decision === "reject") {
    p.status = "rejected";
    log(p, { actor: judge, now }, "verdict", `Rejected: ${result.reasons[0] ?? result.summary}`);
    return p;
  }
  p.status = "judge_approved";
  const plan = planCouncil(p, newId());
  p.council = { version, plan, phase: 0, statements: [], questions: [], debate: [], stances: [], conditions: [], summary: "" };
  log(p, { actor: judge, now }, "verdict", `Approved. Council plan: ${plan.tier} (${plan.seats.length} seat${plan.seats.length === 1 ? "" : "s"}). ${plan.reason}`);
  return p;
}

/* ------------------------------ AI Council ------------------------------ */

/**
 * After the judge approves, the owner either convenes the council or, on the
 * fast track, finishes with the judge's own ratings.
 */
export function advanceFromJudge(current: Project, ctx: Ctx, convene: boolean): Project {
  assertOwner(current, ctx.actor);
  if (current.status !== "judge_approved" || !current.council || !current.verdict) {
    throw conflict("not_ready", "The council opens after the AI Judge approves.");
  }
  const p = clone(current);
  const council = p.council!;
  if (council.plan.tier === "fast" && !convene) {
    p.score = computeScore([p.verdict!.ratings], p.version, ctx.now);
    p.status = afterScore(p);
    log(p, ctx, "scored", `Fast track, no council. Approval score ${p.score.total}/100 (${p.score.band.replace("_", " ")}) from the AI Judge's ratings.${waitNote(p)}`);
    return p;
  }
  p.status = "council_discuss";
  council.phase = 1;
  log(p, ctx, "council_convened", `Council convened: ${council.plan.tier}, ${council.plan.seats.length} members.`);
  return p;
}

export function completeDiscuss(
  current: Project,
  version: number,
  result: DiscussResult,
  analyser: string,
  now: string,
  newId: () => string,
): Project | null {
  if (current.version !== version || current.status !== "council_discuss" || !current.council) return null;
  const p = clone(current);
  const council = p.council!;
  delete p.aiError;
  council.analyser = analyser;
  council.statements = result.statements;
  council.questions = result.questions.slice(0, LIMITS.councilQuestionsMax).map((q) => ({ id: newId(), member: q.member, question: q.question }));
  const actor = systemActor(now, "AI Council", "ai-council");
  if (council.questions.length) {
    council.phase = 2;
    p.status = "council_questions";
    log(p, { actor, now }, "council_discussed", `The council has ${council.questions.length} question${council.questions.length === 1 ? "" : "s"} for the team.`);
  } else {
    council.phase = 3;
    p.status = "council_debate";
    log(p, { actor, now }, "council_discussed", "The council had no questions for the team and moved to the debate.");
  }
  return p;
}

export function answerCouncilQuestions(current: Project, ctx: Ctx, answers: unknown): Project {
  assertOwner(current, ctx.actor);
  if (current.status !== "council_questions" || !current.council) {
    throw conflict("answers_closed", "Answers can be given while the council's questions are open.");
  }
  if (!Array.isArray(answers) || answers.length === 0) throw invalid("Send at least one answer.");
  const p = clone(current);
  const council = p.council!;
  let count = 0;
  for (const raw of answers) {
    const a = raw as { questionId?: unknown; answer?: unknown };
    const q = council.questions.find((x) => x.id === a.questionId);
    if (!q) throw invalid("An answer refers to a question that is not open.");
    q.answer = text(a.answer, "Answer", LIMITS.answerMax);
    q.answeredAt = ctx.now;
    count += 1;
  }
  log(p, ctx, "council_answered", `${count} answer${count === 1 ? "" : "s"} given to the council.`);
  if (council.questions.every((q) => q.answer)) {
    council.phase = 3;
    p.status = "council_debate";
    log(p, ctx, "council_debating", "Every council question answered. The council is debating.");
  }
  return p;
}

export function completeDebate(current: Project, version: number, result: DebateResult, now: string): Project | null {
  if (current.version !== version || current.status !== "council_debate" || !current.council) return null;
  const p = clone(current);
  const council = p.council!;
  delete p.aiError;
  council.phase = 3;
  council.debate = result.debate;
  council.stances = result.stances;
  council.conditions = result.conditions;
  council.summary = result.summary;
  council.completedAt = now;
  p.score = computeScore(result.stances.map((s) => s.ratings), p.version, now);
  p.status = afterScore(p);
  const votes = (v: string) => result.stances.filter((s) => s.vote === v).length;
  log(
    p,
    { actor: systemActor(now, "AI Council", "ai-council"), now },
    "scored",
    `Consensus: ${votes("approve")} approve, ${votes("conditional")} conditional, ${votes("against")} against. Approval score ${p.score.total}/100 (${p.score.band.replace("_", " ")}).${waitNote(p)}`,
  );
  return p;
}

/** A scored project waits for a human when the team asked for one; otherwise it is final. */
function afterScore(p: Project): ProjectStatus {
  return p.humanReview === false ? "scored" : "awaiting_human";
}

function waitNote(p: Project): string {
  return p.status === "awaiting_human" ? " Waiting for a human reviewer to accept it." : "";
}

/**
 * The optional human gate. After the AI Judge and AI Council have scored a
 * project, a reviewer or admin accepts the result (it becomes final) or sends
 * it back with a reason (the team fixes it and uploads a new version).
 */
export function decideHuman(current: Project, ctx: Ctx, input: { decision: unknown; comment?: unknown }): Project {
  if (ctx.actor.role === "team") throw forbidden("Only reviewers and admins can accept or send back a project.");
  if (current.status !== "awaiting_human" || !current.score) {
    throw conflict("not_waiting", "This project is not waiting for a human review.");
  }
  const decision = input.decision === "accept" ? "accepted" : input.decision === "reject" ? "rejected" : null;
  if (!decision) throw invalid('decision must be "accept" or "reject".');
  const comment = text(input.comment, "Reason", 2000, decision === "rejected");
  const p = clone(current);
  p.humanDecision = {
    decision,
    reviewerId: ctx.actor.id,
    reviewerName: ctx.actor.name,
    reviewerTitle: ctx.actor.title ?? "",
    comment,
    version: p.version,
    at: ctx.now,
  };
  if (decision === "accepted") {
    p.status = "scored";
    log(p, ctx, "human_accepted", `Accepted by ${ctx.actor.name}. Approval score ${p.score!.total}/100 is now final.${comment ? ` ${comment}` : ""}`);
  } else {
    p.status = "rejected";
    log(p, ctx, "human_rejected", `Sent back by ${ctx.actor.name}: ${comment}`);
  }
  return p;
}

/** Records that a background AI step failed so the owner can retry it. */
export function failAi(current: Project, version: number, message: string, now: string): Project | null {
  if (current.version !== version || !AI_WORKING.includes(current.status)) return null;
  const p = clone(current);
  p.aiError = message.slice(0, 300);
  log(p, { actor: systemActor(now, "AI step"), now }, "ai_failed", p.aiError);
  return p;
}

export function retryAi(current: Project, ctx: Ctx): Project {
  assertOwner(current, ctx.actor);
  if (!current.aiError || !AI_WORKING.includes(current.status)) throw conflict("not_ready", "There is nothing to retry.");
  const p = clone(current);
  delete p.aiError;
  log(p, ctx, "retry", "Retrying the AI step.");
  return p;
}

/* ------------------------------ Fix suggestions ------------------------------ */

export function requestSuggestion(current: Project, ctx: Ctx, findingId: string): Project {
  if (ctx.actor.role === "team" && current.ownerId !== ctx.actor.id) throw forbidden("Only the project team and reviewers can ask for a fix.");
  if (["awaiting_upload", "analysing", "attention"].includes(current.status)) {
    throw conflict("not_ready", "Fix suggestions are available once AI Insights are ready.");
  }
  const p = clone(current);
  const f = p.findings.find((x) => x.id === findingId && x.version === p.version);
  if (!f) throw new AuditError(404, "not_found", "Finding not found.");
  if (f.suggestion?.status === "working") throw conflict("suggestion_running", "A suggestion is already being written for this finding.");
  const used = p.findings.filter((x) => x.version === p.version && x.suggestion && x !== f).length;
  if (used >= LIMITS.suggestionsMax) throw conflict("too_many_suggestions", `At most ${LIMITS.suggestionsMax} fix suggestions can be requested per version.`);
  f.suggestion = { status: "working", at: ctx.now };
  log(p, ctx, "fix_requested", `Fix suggestion requested for "${f.title}".`);
  return p;
}

export function completeSuggestion(current: Project, findingId: string, result: SuggestResult, now: string): Project | null {
  const p = clone(current);
  const f = p.findings.find((x) => x.id === findingId);
  if (!f || f.suggestion?.status !== "working") return null;
  f.suggestion = { status: "done", explanation: result.explanation, after: result.after, ...(result.before ? { before: result.before } : {}), at: now };
  return p;
}

export function failSuggestion(current: Project, findingId: string, message: string, now: string): Project | null {
  const p = clone(current);
  const f = p.findings.find((x) => x.id === findingId);
  if (!f || f.suggestion?.status !== "working") return null;
  f.suggestion = { status: "failed", message: message.slice(0, 200), at: now };
  return p;
}

/* ------------------------------ Findings ------------------------------ */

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
