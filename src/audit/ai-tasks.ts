import type { DraftFinding, QA } from "./analyzer";
import { ROSTER } from "./council";
import type { AiTask, Evidence, Finding, Project } from "./model";
import { workKey, type PipelineDeps, type ScanOutput } from "./pipeline";
import { maskText } from "./scan";
import { updateProject } from "./store";
import { completeDebate, completeDiscuss, completeSuggestion, completeVerdict, failAi, failSuggestion } from "./workflow";

/**
 * Background AI steps that run after the API has saved a status change:
 * the judge's verdict, the council's two AI phases, and fix suggestions.
 * In AWS the API Lambda invokes the pipeline Lambda with an AiTask; locally
 * and in tests the same function is called in-process.
 *
 * Everything the team wrote (answers, descriptions) is masked here before a
 * model sees it, exactly like uploaded files.
 */

/** Hands a task to whatever runs it. */
export type Dispatch = (task: AiTask) => Promise<void>;

const draftOf = (f: Finding): DraftFinding => ({ title: f.title, severity: f.severity, category: f.category, evidence: f.evidence, fix: f.fix, source: f.source });

async function scannedOf(deps: PipelineDeps, p: Project): Promise<ScanOutput | null> {
  return deps.storage.getJson<ScanOutput>(workKey(p.id, p.version, "scanned")).catch(() => null);
}

async function brief(deps: PipelineDeps, p: Project) {
  const insights = p.insights;
  if (!insights || insights.version !== p.version) throw new Error("There is no AI Insights result for this version.");
  const scanned = await scannedOf(deps, p);
  const judgeQa: QA[] = p.questions
    .filter((q) => q.version === p.version && q.answer)
    .map((q) => ({ category: q.category, question: q.question, answer: maskText(q.answer!) }));
  return {
    description: scanned?.description ?? maskText(p.description),
    summary: insights.summary,
    logic: insights.logic,
    conflicts: insights.conflicts,
    findings: p.findings.filter((f) => f.version === p.version && f.status === "open").map(draftOf),
    judgeQa,
  };
}

/** The masked source lines around a finding's evidence, so a fix can be written against real code. */
export function contextFor(files: ScanOutput["files"] | undefined, evidence: Evidence): string {
  const file = files?.find((f) => f.path === evidence.file);
  if (!file) return "";
  const lines = file.text.split("\n");
  const loc = evidence.location ?? "";
  const line = /line (\d+)/.exec(loc);
  const cell = /cell (\d+)/.exec(loc);
  let from = 0;
  let to = 40;
  if (line) {
    from = Math.max(0, Number(line[1]) - 9);
    to = from + 24;
  } else if (cell) {
    const start = lines.findIndex((l) => new RegExp(`# (?:%% )?\\[cell ${cell[1]}\\b`).test(l));
    if (start >= 0) {
      from = start;
      to = start + 40;
    }
  }
  return lines.slice(from, to).join("\n").slice(0, 3000);
}

function describeFailure(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return `The AI step could not finish: ${raw}`.slice(0, 300);
}

export async function runAiTask(task: AiTask, deps: PipelineDeps): Promise<void> {
  const p = await deps.store.getProject(task.projectId);
  if (!p || p.version !== task.version) return;
  try {
    switch (task.task) {
      case "verdict": {
        if (p.status !== "judging") return;
        const b = await brief(deps, p);
        const result = await deps.analyzer.verdict({
          description: b.description,
          summary: b.summary,
          logic: b.logic,
          conflicts: b.conflicts,
          findings: b.findings,
          qa: b.judgeQa,
        });
        await updateProject(deps.store, p.id, (cur) => completeVerdict(cur, task.version, result, deps.analyzer.name, deps.now(), deps.newId));
        return;
      }

      case "council_discuss": {
        if (p.status !== "council_discuss" || !p.council || !p.verdict) return;
        const b = await brief(deps, p);
        const result = await deps.analyzer.councilDiscuss({
          ...b,
          verdict: { decision: p.verdict.decision, summary: p.verdict.summary, reasons: p.verdict.reasons, ratings: p.verdict.ratings },
          members: p.council.plan.seats.map((s) => ({ id: s.id, title: ROSTER[s.id].title, focus: ROSTER[s.id].focus, why: s.why })),
          maxQuestions: p.council.plan.tier === "full" ? 5 : 3,
        });
        await updateProject(deps.store, p.id, (cur) => completeDiscuss(cur, task.version, result, deps.analyzer.name, deps.now(), deps.newId));
        return;
      }

      case "council_debate": {
        if (p.status !== "council_debate" || !p.council || !p.verdict) return;
        const b = await brief(deps, p);
        const result = await deps.analyzer.councilDebate({
          ...b,
          verdict: { decision: p.verdict.decision, summary: p.verdict.summary, reasons: p.verdict.reasons, ratings: p.verdict.ratings },
          members: p.council.plan.seats.map((s) => ({ id: s.id, title: ROSTER[s.id].title, focus: ROSTER[s.id].focus, why: s.why })),
          statements: p.council.statements,
          councilQa: p.council.questions.filter((q) => q.answer).map((q) => ({ member: q.member, question: q.question, answer: maskText(q.answer!) })),
        });
        await updateProject(deps.store, p.id, (cur) => completeDebate(cur, task.version, result, deps.now()));
        return;
      }

      case "suggest_fix": {
        const finding = p.findings.find((f) => f.id === task.findingId);
        if (!finding || finding.suggestion?.status !== "working") return;
        const scanned = await scannedOf(deps, p);
        const result = await deps.analyzer.suggestFix({
          description: scanned?.description ?? maskText(p.description),
          finding: draftOf(finding),
          context: contextFor(scanned?.files, finding.evidence),
        });
        await updateProject(deps.store, p.id, (cur) => completeSuggestion(cur, task.findingId, result, deps.now()));
        return;
      }
    }
  } catch (error) {
    const message = describeFailure(error);
    if (task.task === "suggest_fix") {
      await updateProject(deps.store, p.id, (cur) => failSuggestion(cur, task.findingId, message, deps.now()));
    } else {
      await updateProject(deps.store, p.id, (cur) => failAi(cur, task.version, message, deps.now()));
    }
  }
}

/** Runs a task right away and waits for it (tests). */
export const inlineDispatch =
  (deps: PipelineDeps): Dispatch =>
  (task) =>
    runAiTask(task, deps);

/** Runs a task shortly after the request returns, like the real background Lambda (local dev server). */
export const backgroundDispatch =
  (deps: PipelineDeps, delayMs = 0): Dispatch =>
  (task) => {
    setTimeout(() => void runAiTask(task, deps).catch((error) => console.error("[ai-task] crashed", error)), delayMs);
    return Promise.resolve();
  };
