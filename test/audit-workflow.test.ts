import { describe, expect, it } from "vitest";
import type { DebateResult, DiscussResult, VerdictResult } from "../src/audit/analyzer";
import type { MemberId, Project, Ratings, UserProfile } from "../src/audit/model";
import { bandFor, computeScore } from "../src/audit/scoring";
import { DEMO_USERS } from "../src/audit/users";
import {
  advanceFromJudge,
  answerCouncilQuestions,
  answerQuestions,
  beginAnalysis,
  canView,
  completeAnalysis,
  completeDebate,
  completeDiscuss,
  completeSuggestion,
  completeVerdict,
  continueToJudge,
  createProject,
  failAi,
  failSuggestion,
  pendingTask,
  requestSuggestion,
  retryAi,
  startVersion,
  updateFinding,
} from "../src/audit/workflow";

const NOW = "2026-12-13T10:00:00.000Z";
const users: UserProfile[] = DEMO_USERS.map((u) => ({ ...u, createdAt: NOW, updatedAt: NOW }));
const u = (id: string) => users.find((x) => x.id === `demo-${id}`)!;
let n = 0;
const newId = () => `id-${++n}`;
const ctx = (who: string) => ({ actor: u(who), now: NOW, newId });
const ratings = (r: number[]): Ratings => ({ feasibility: r[0]!, value: r[1]!, validity: r[2]!, privacy: r[3]!, ethics: r[4]! });

const emptyInsights = { summary: "s", strengths: [], logic: "l", conflicts: [], filesAnalysed: ["model.ipynb"], filesSkipped: [], analyser: "test", analysedAt: NOW, droppedFindings: 0 };

function analysedProject(description = "Weekly forecast for supply planners.", withFinding = true): Project {
  let p = createProject(ctx("team-asha"), { name: "Forecast", description, humanReview: false });
  p = { ...p, pendingUploadKey: `uploads/${p.id}/v1/model.ipynb` };
  p = beginAnalysis(p, { key: `uploads/${p.id}/v1/model.ipynb`, name: "model.ipynb", size: 10 }, NOW)!;
  return completeAnalysis(
    p,
    1,
    {
      insights: emptyInsights,
      findings: withFinding ? [{ title: "Train-only accuracy", severity: "high", category: "validity", evidence: { file: "model.ipynb" }, fix: "Hold out a test set", source: "ai" }] : [],
      questions: [
        { category: "feasibility", question: "Where will new data come from?" },
        { category: "alternatives", question: "Does this already exist?" },
      ],
    },
    NOW,
    newId,
  )!;
}

const answerAll = (p: Project) => answerQuestions(p, ctx("team-asha"), p.questions.map((q) => ({ questionId: q.id, answer: "Our answer, in detail." })));
const judging = () => answerAll(continueToJudge(analysedProject(), ctx("team-asha")));
const verdict = (decision: "approve" | "reject", r = ratings([8, 7, 6, 9, 8])): VerdictResult => ({ decision, summary: "Because.", reasons: ["A reason."], ratings: r });
const approved = (description?: string, withFinding = true) =>
  completeVerdict(answerAll(continueToJudge(analysedProject(description, withFinding), ctx("team-asha"))), 1, verdict("approve"), "test", NOW, newId)!;

describe("scoring", () => {
  it("matches the worked example in the proposal: 8,7,6,9,8 → 75", () => {
    const score = computeScore([ratings([8, 7, 6, 9, 8])], 1, NOW);
    expect(score.breakdown.map((b) => b.points)).toEqual([20, 17.5, 12, 13.5, 12]);
    expect(score.total).toBe(75);
    expect(score.band).toBe("approved");
  });

  it("averages several raters per criterion and applies the bands", () => {
    const score = computeScore([ratings([10, 10, 10, 10, 10]), ratings([0, 0, 0, 0, 0])], 1, NOW);
    expect(score.total).toBe(50);
    expect(score.band).toBe("conditional");
    expect(bandFor(74.9)).toBe("conditional");
    expect(bandFor(49.9)).toBe("not_approved");
  });
});

describe("AI Insights → AI Judge", () => {
  it("waits at insights until the owner chooses to continue", () => {
    let p = analysedProject();
    expect(p.status).toBe("insights");
    expect(p.questions).toHaveLength(2);
    expect(() => answerQuestions(p, ctx("team-asha"), [{ questionId: p.questions[0]!.id, answer: "x" }])).toThrow(/questions are open/);
    expect(() => continueToJudge(p, ctx("team-vikram"))).toThrow(/project team/);
    p = continueToJudge(p, ctx("team-asha"));
    expect(p.status).toBe("questions");
    expect(() => continueToJudge(p, ctx("team-asha"))).toThrow(/ready/);
  });

  it("goes straight to judging when the judge had no questions", () => {
    let p = createProject(ctx("team-asha"), { name: "x", description: "y" });
    p = { ...p, pendingUploadKey: "uploads/a/v1/a.py" };
    p = beginAnalysis(p, { key: "uploads/a/v1/a.py", name: "a.py", size: 1 }, NOW)!;
    p = completeAnalysis(p, 1, { insights: emptyInsights, findings: [], questions: [] }, NOW, newId)!;
    expect(continueToJudge(p, ctx("team-asha")).status).toBe("judging");
  });

  it("judges only after every question is answered, and only the owner answers", () => {
    let p = continueToJudge(analysedProject(), ctx("team-asha"));
    expect(() => answerQuestions(p, ctx("team-vikram"), [{ questionId: p.questions[0]!.id, answer: "x" }])).toThrow(/project team/);
    p = answerQuestions(p, ctx("team-asha"), [{ questionId: p.questions[0]!.id, answer: "From the core banking feed." }]);
    expect(p.status).toBe("questions");
    p = answerAll(p);
    expect(p.status).toBe("judging");
    expect(pendingTask(p)).toEqual({ task: "verdict", projectId: p.id, version: 1 });
  });

  it("rejects, then a new version starts a fresh review", () => {
    let p = completeVerdict(judging(), 1, verdict("reject"), "test", NOW, newId)!;
    expect(p.status).toBe("rejected");
    expect(p.verdict).toMatchObject({ decision: "reject", reasons: ["A reason."] });
    expect(p.council).toBeUndefined();
    p = startVersion(p, ctx("team-asha"), `uploads/${p.id}/v2/model.ipynb`, true);
    expect(p).toMatchObject({ version: 2, status: "awaiting_upload" });
    expect(p.verdict).toBeUndefined();
    expect(() => startVersion(p, ctx("team-vikram"), "k", true)).toThrow(/project team/);
  });

  it("lets the owner fix the issues and upload a new version before the judge starts", () => {
    const p = startVersion(analysedProject(), ctx("team-asha"), "uploads/x/v2/a.py", true);
    expect(p).toMatchObject({ version: 2, status: "awaiting_upload" });
  });

  it("does not allow a new version while the judge or council is working", () => {
    expect(() => startVersion(judging(), ctx("team-asha"), "k", true)).toThrow(/new version can be uploaded/);
  });

  it("ignores stale verdicts for another version or status", () => {
    const p = judging();
    expect(completeVerdict(p, 2, verdict("approve"), "t", NOW, newId)).toBeNull();
    expect(completeVerdict(analysedProject(), 1, verdict("approve"), "t", NOW, newId)).toBeNull();
  });
});

describe("AI Council", () => {
  it("makes a council plan when the judge approves, and waits for the owner", () => {
    const p = approved("Predicts repayment to set credit limits.");
    expect(p.status).toBe("judge_approved");
    expect(p.council).toMatchObject({ phase: 0, plan: { tier: "standard" } });
    expect(p.council!.plan.seats.map((s) => s.id)).toContain("sector");
    expect(pendingTask(p)).toBeNull();
  });

  it("runs three phases: discuss, ask the team, debate, then scores from the members' ratings", () => {
    let p = advanceFromJudge(approved("Predicts repayment to set credit limits."), ctx("team-asha"), false);
    expect(p).toMatchObject({ status: "council_discuss", council: { phase: 1 } });
    expect(pendingTask(p)).toMatchObject({ task: "council_discuss" });
    const seats = p.council!.plan.seats.map((s) => s.id);

    const discuss: DiscussResult = {
      statements: seats.map((member) => ({ member, text: `${member} speaks.`, concerns: [] })),
      questions: [{ member: seats[0]!, question: "Who owns it?" }, { member: seats[1]!, question: "Where is the data from?" }],
    };
    p = completeDiscuss(p, 1, discuss, "test", NOW, newId)!;
    expect(p).toMatchObject({ status: "council_questions", council: { phase: 2 } });
    expect(p.council!.questions).toHaveLength(2);

    // The team answers the council's own questions, not the judge's.
    expect(() => answerQuestions(p, ctx("team-asha"), [{ questionId: p.council!.questions[0]!.id, answer: "x" }])).toThrow(/questions are open/);
    expect(() => answerCouncilQuestions(p, ctx("team-vikram"), [{ questionId: p.council!.questions[0]!.id, answer: "x" }])).toThrow(/project team/);
    p = answerCouncilQuestions(p, ctx("team-asha"), [{ questionId: p.council!.questions[0]!.id, answer: "The platform team." }]);
    expect(p.status).toBe("council_questions");
    p = answerCouncilQuestions(p, ctx("team-asha"), [{ questionId: p.council!.questions[1]!.id, answer: "Core banking, nightly." }]);
    expect(p).toMatchObject({ status: "council_debate", council: { phase: 3 } });

    const debate: DebateResult = {
      debate: [{ member: seats[0]!, to: seats[1]!, text: "I disagree." }],
      stances: seats.map((member, i) => ({ member, vote: i === 0 ? "conditional" : "approve", reasoning: "Because.", ratings: i === 0 ? ratings([6, 6, 6, 6, 6]) : ratings([10, 10, 10, 10, 10]) })),
      conditions: ["Fix the evaluation."],
      summary: "Mostly agreed.",
    };
    p = completeDebate(p, 1, debate, NOW)!;
    expect(p.status).toBe("scored");
    expect(p.score!.reviewers).toBe(seats.length);
    const expected = computeScore(debate.stances.map((s) => s.ratings), 1, NOW);
    expect(p.score).toMatchObject({ total: expected.total, band: expected.band });
    expect(p.council).toMatchObject({ conditions: ["Fix the evaluation."], summary: "Mostly agreed." });
    expect(p.audit.map((a) => a.action)).toEqual(expect.arrayContaining(["verdict", "council_convened", "council_discussed", "council_answered", "council_debating", "scored"]));
  });

  it("skips straight to the debate when the council has no questions", () => {
    let p = advanceFromJudge(approved("Predicts repayment to set credit limits."), ctx("team-asha"), false);
    const seats = p.council!.plan.seats.map((s) => s.id);
    p = completeDiscuss(p, 1, { statements: seats.map((member) => ({ member, text: "ok", concerns: [] })), questions: [] }, "t", NOW, newId)!;
    expect(p.status).toBe("council_debate");
  });

  it("finishes on the fast track with the judge's ratings, unless the owner convenes the council anyway", () => {
    const fast = approved(undefined, false);
    expect(fast.council!.plan.tier).toBe("fast");
    expect(() => advanceFromJudge(fast, ctx("team-vikram"), false)).toThrow(/project team/);
    const done = advanceFromJudge(fast, ctx("team-asha"), false);
    expect(done).toMatchObject({ status: "scored", score: { total: 75, band: "approved", reviewers: 1 } });

    const convened = advanceFromJudge(fast, ctx("team-asha"), true);
    expect(convened.status).toBe("council_discuss");
  });

  it("can only advance from the judge once it has approved", () => {
    expect(() => advanceFromJudge(analysedProject(), ctx("team-asha"), true)).toThrow(/after the AI Judge approves/);
  });

  it("ignores council results that arrive for the wrong phase", () => {
    const p = approved();
    expect(completeDiscuss(p, 1, { statements: [], questions: [] }, "t", NOW, newId)).toBeNull();
    expect(completeDebate(p, 1, { debate: [], stances: [], conditions: [], summary: "" }, NOW)).toBeNull();
  });
});

describe("failures and retries", () => {
  it("records a failed AI step, stops polling for it, and lets only the owner retry", () => {
    let p = failAi(judging(), 1, "Model unavailable", NOW)!;
    expect(p.aiError).toBe("Model unavailable");
    expect(p.status).toBe("judging");
    expect(pendingTask(p)).toBeNull();
    expect(() => retryAi(p, ctx("team-vikram"))).toThrow(/project team/);
    p = retryAi(p, ctx("team-asha"));
    expect(p.aiError).toBeUndefined();
    expect(pendingTask(p)).toMatchObject({ task: "verdict" });
    expect(() => retryAi(p, ctx("team-asha"))).toThrow(/nothing to retry/);
  });

  it("only fails projects that are waiting on an AI step", () => {
    expect(failAi(analysedProject(), 1, "x", NOW)).toBeNull();
  });
});

describe("fix suggestions", () => {
  it("requests, completes and fails a suggestion for one finding", () => {
    const base = analysedProject();
    const id = base.findings[0]!.id;
    expect(() => requestSuggestion(base, ctx("team-vikram"), id)).toThrow(/Only the project team/);
    expect(() => requestSuggestion(base, ctx("team-asha"), "missing")).toThrow(/not found/i);
    const asked = requestSuggestion(base, ctx("team-asha"), id);
    expect(asked.findings[0]!.suggestion).toMatchObject({ status: "working" });
    expect(() => requestSuggestion(asked, ctx("team-asha"), id)).toThrow(/already being written/);

    const done = completeSuggestion(asked, id, { explanation: "Because.", after: "x = 1", before: "x = 0" }, NOW)!;
    expect(done.findings[0]!.suggestion).toEqual({ status: "done", explanation: "Because.", after: "x = 1", before: "x = 0", at: NOW });
    expect(completeSuggestion(done, id, { explanation: "again", after: "y" }, NOW)).toBeNull();

    const failed = failSuggestion(asked, id, "Model unavailable", NOW)!;
    expect(failed.findings[0]!.suggestion).toMatchObject({ status: "failed", message: "Model unavailable" });
    // A failed suggestion can be asked for again.
    expect(requestSuggestion(failed, ctx("team-asha"), id).findings[0]!.suggestion!.status).toBe("working");
  });

  it("lets reviewers ask too, but not before insights exist", () => {
    const base = analysedProject();
    expect(requestSuggestion(base, ctx("privacy"), base.findings[0]!.id).findings[0]!.suggestion!.status).toBe("working");
    const fresh = createProject(ctx("team-asha"), { name: "x", description: "y" });
    expect(() => requestSuggestion(fresh, ctx("team-asha"), "f")).toThrow(/once AI Insights are ready/);
  });
});

describe("findings and access", () => {
  it("lets reviewers override AI findings with a recorded reason", () => {
    let p = analysedProject();
    const f = p.findings[0]!;
    expect(() => updateFinding(p, ctx("team-asha"), f.id, { status: "dismissed", reason: "x" })).toThrow(/Only reviewers/);
    expect(() => updateFinding(p, ctx("privacy"), f.id, { status: "dismissed" })).toThrow(/Reason is required/);
    p = updateFinding(p, ctx("privacy"), f.id, { status: "dismissed", reason: "Evaluation is in a separate repo." });
    expect(p.findings[0]).toMatchObject({ status: "dismissed", dismissedBy: "Daniel Fernandes" });
    expect(p.audit.at(-1)).toMatchObject({ action: "override" });
  });

  it("shows teams only their own projects", () => {
    const p = analysedProject();
    expect(canView(p, u("team-asha"))).toBe(true);
    expect(canView(p, u("team-vikram"))).toBe(false);
    expect(canView(p, u("legal"))).toBe(true);
  });

  it("ignores uploads that don't match the expected key", () => {
    const p = createProject(ctx("team-asha"), { name: "x", description: "y" });
    expect(beginAnalysis({ ...p, pendingUploadKey: "uploads/a/v1/a.py" }, { key: "uploads/a/v1/other.py", name: "other.py", size: 1 }, NOW)).toBeNull();
  });
});

describe("types", () => {
  it("lists every member id the council can seat", () => {
    const all: MemberId[] = ["caio", "legal", "privacy", "ethics", "domain", "advisor", "qa", "security", "validator", "data_quality", "finance", "oss_ip", "mlops", "sector"];
    expect(new Set(all).size).toBe(14);
  });
});
