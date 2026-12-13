import { describe, expect, it } from "vitest";
import { STAGE_INFO, type Project, type UserProfile } from "../src/audit/model";
import { bandFor, computeScore } from "../src/audit/scoring";
import { DEMO_USERS } from "../src/audit/users";
import {
  answerQuestions,
  beginAnalysis,
  canView,
  completeAnalysis,
  createProject,
  defaultAssignments,
  setAssignments,
  startVersion,
  submitReview,
  updateFinding,
} from "../src/audit/workflow";

const NOW = "2026-12-13T10:00:00.000Z";
const users: UserProfile[] = DEMO_USERS.map((u) => ({ ...u, stages: [...u.stages], createdAt: NOW, updatedAt: NOW }));
const u = (id: string) => users.find((x) => x.id === `demo-${id}`)!;
let n = 0;
const ctx = (who: string) => ({ actor: u(who), now: NOW, newId: () => `id-${++n}` });

function analysedProject(): Project {
  let p = createProject(ctx("team-asha"), { name: "Credit scoring", description: "Predicts repayment." }, defaultAssignments(users, "demo-team-asha"));
  p = { ...p, pendingUploadKey: `uploads/${p.id}/v1/model.ipynb` };
  p = beginAnalysis(p, { key: `uploads/${p.id}/v1/model.ipynb`, name: "model.ipynb", size: 10 }, NOW)!;
  p = completeAnalysis(
    p,
    1,
    {
      insights: { summary: "s", strengths: [], logic: "l", conflicts: [], filesAnalysed: ["model.ipynb"], filesSkipped: [], analyser: "test", analysedAt: NOW, droppedFindings: 0 },
      findings: [{ title: "Train-only accuracy", severity: "high", category: "validity", evidence: { file: "model.ipynb" }, fix: "Hold out a test set", source: "ai" }],
      questions: [
        { category: "feasibility", question: "Where will new data come from?" },
        { category: "value", question: "Who saves time?" },
      ],
    },
    NOW,
    () => `id-${++n}`,
  )!;
  return p;
}

function answerAll(p: Project): Project {
  return answerQuestions(p, ctx("team-asha"), p.questions.map((q) => ({ questionId: q.id, answer: "Our answer." })));
}

const checklist = (stage: 1 | 2 | 3) => Object.fromEntries(STAGE_INFO[stage].checklist.map((item) => [item.id, true]));
const pass = { stage: 1, decision: "pass", checklist: checklist(1) };
const accept = { stage: 2, decision: "accept", checklist: checklist(2) };
const ratings = (r: number[]) => ({ feasibility: r[0], value: r[1], validity: r[2], privacy: r[3], ethics: r[4] });

describe("scoring", () => {
  it("matches the worked example in the proposal: 8,7,6,9,8 → 75", () => {
    const score = computeScore([ratings([8, 7, 6, 9, 8]) as never], 1, NOW);
    expect(score.breakdown.map((b) => b.points)).toEqual([20, 17.5, 12, 13.5, 12]);
    expect(score.total).toBe(75);
    expect(score.band).toBe("approved");
  });

  it("averages several reviewers per criterion and applies the bands", () => {
    const score = computeScore([ratings([10, 10, 10, 10, 10]), ratings([0, 0, 0, 0, 0])] as never, 1, NOW);
    expect(score.total).toBe(50);
    expect(score.band).toBe("conditional");
    expect(bandFor(74.9)).toBe("conditional");
    expect(bandFor(49.9)).toBe("not_approved");
  });
});

describe("three-stage workflow", () => {
  it("assigns default reviewers by stage and never the owner", () => {
    const p = analysedProject();
    expect(p.assignments).toEqual({ "1": ["demo-domain", "demo-privacy"], "2": ["demo-legal", "demo-ethics"], "3": ["demo-caio", "demo-advisor"] });
  });

  it("requires at least one reviewer for every stage when a project is created", () => {
    expect(() => createProject(ctx("team-asha"), { name: "No reviewers", description: "x" }, { "1": ["demo-domain"], "2": [], "3": ["demo-caio"] }))
      .toThrow(/at least one reviewer to Stage 2/);
  });

  it("opens Stage 1 only after every AI Judge question is answered", () => {
    let p = analysedProject();
    expect(p.status).toBe("questions");
    expect(() => submitReview(p, ctx("domain"), pass)).toThrow(/not open/);
    p = answerQuestions(p, ctx("team-asha"), [{ questionId: p.questions[0]!.id, answer: "From the core banking feed." }]);
    expect(p.status).toBe("questions");
    p = answerAll(p);
    expect(p.status).toBe("stage1");
  });

  it("only lets the owner answer questions", () => {
    const p = analysedProject();
    expect(() => answerQuestions(p, ctx("team-vikram"), [{ questionId: p.questions[0]!.id, answer: "x" }])).toThrow(/project team/);
  });

  it("moves on only when every assigned reviewer approves, in stage order", () => {
    let p = answerAll(analysedProject());
    expect(() => submitReview(p, ctx("legal"), accept)).toThrow(/Stage 1 is open/);
    expect(() => submitReview(p, ctx("domain"), { stage: 1, decision: "pass" })).toThrow(/Confirm every Stage 1 checklist item/);
    p = submitReview(p, ctx("domain"), pass);
    expect(p.status).toBe("stage1");
    expect(() => submitReview(p, ctx("domain"), pass)).toThrow(/already/);
    p = submitReview(p, ctx("privacy"), pass);
    expect(p.status).toBe("stage2");

    p = submitReview(p, ctx("legal"), accept);
    p = submitReview(p, ctx("ethics"), accept);
    expect(p.status).toBe("stage3");

    p = submitReview(p, ctx("caio"), { stage: 3, decision: "score", ratings: ratings([8, 7, 6, 9, 8]), checklist: checklist(3) });
    expect(p.status).toBe("stage3");
    p = submitReview(p, ctx("advisor"), { stage: 3, decision: "score", ratings: ratings([8, 7, 6, 9, 8]), checklist: checklist(3) });
    expect(p.status).toBe("scored");
    expect(p.score).toMatchObject({ total: 75, band: "approved", reviewers: 2 });
    expect(p.audit.map((a) => a.action)).toContain("scored");
  });

  it("blocks reviewers who aren't assigned, team members, and self-review", () => {
    let p = answerAll(analysedProject());
    expect(() => submitReview(p, ctx("caio"), pass)).toThrow(/not assigned/);
    expect(() => submitReview(p, ctx("team-vikram"), pass)).toThrow(/Only reviewers/);
    // An admin who owns a project can't review it, even if assigned.
    p = { ...p, ownerId: "demo-admin", assignments: { ...p.assignments, "1": ["demo-admin"] } };
    expect(() => submitReview(p, ctx("admin"), pass)).toThrow(/own project/);
  });

  it("sends the project back for fixes, then repeats Stage 1 on the new version", () => {
    let p = answerAll(analysedProject());
    expect(() => submitReview(p, ctx("domain"), { stage: 1, decision: "fixes" })).toThrow(/at least one fix/);
    p = submitReview(p, ctx("domain"), { stage: 1, decision: "fixes", fixes: ["Report accuracy on a hold-out set"] });
    expect(p.status).toBe("fixes_needed");

    p = startVersion(p, ctx("team-asha"), `uploads/${p.id}/v2/model.ipynb`, true);
    expect(p).toMatchObject({ version: 2, status: "awaiting_upload" });
    p = beginAnalysis(p, { key: `uploads/${p.id}/v2/model.ipynb`, name: "model.ipynb", size: 10 }, NOW)!;
    p = completeAnalysis(p, 2, { insights: { summary: "s", strengths: [], logic: "l", conflicts: [], filesAnalysed: [], filesSkipped: [], analyser: "t", analysedAt: NOW, droppedFindings: 0 }, findings: [], questions: [] }, NOW, () => `id-${++n}`)!;
    expect(p.status).toBe("stage1");
    // The earlier reviewer can decide again on the new version.
    p = submitReview(p, ctx("domain"), pass);
    expect(p.reviews.filter((r) => r.reviewerId === "demo-domain")).toHaveLength(2);
  });

  it("requires a written reason to reject, and a rejected project can start a fresh review", () => {
    let p = answerAll(analysedProject());
    p = submitReview(submitReview(p, ctx("domain"), pass), ctx("privacy"), pass);
    expect(() => submitReview(p, ctx("legal"), { stage: 2, decision: "reject" })).toThrow(/written reason/);
    p = submitReview(p, ctx("legal"), { stage: 2, decision: "reject", comment: "No consent for using applicant data." });
    expect(p.status).toBe("rejected");
    p = startVersion(p, ctx("team-asha"), `uploads/${p.id}/v2/x.ipynb`, true);
    expect(p.status).toBe("awaiting_upload");
    expect(() => startVersion(p, ctx("team-vikram"), "k", true)).toThrow(/project team/);
  });

  it("validates Stage 3 ratings", () => {
    let p = answerAll(analysedProject());
    p = submitReview(submitReview(p, ctx("domain"), pass), ctx("privacy"), pass);
    p = submitReview(submitReview(p, ctx("legal"), accept), ctx("ethics"), accept);
    expect(() => submitReview(p, ctx("caio"), { stage: 3, decision: "score", ratings: ratings([11, 7, 6, 9, 8]) })).toThrow(/0 to 10/);
    expect(() => submitReview(p, ctx("caio"), { stage: 3, decision: "score", ratings: { feasibility: 5 } })).toThrow(/every criterion/);
  });

  it("lets an admin reassign reviewers, never to the owner, and advances if the stage is now complete", () => {
    let p = answerAll(analysedProject());
    p = submitReview(p, ctx("domain"), pass);
    expect(() => setAssignments(p, ctx("domain"), { "1": [] }, users)).toThrow(/Only an admin/);
    expect(() => setAssignments(p, ctx("admin"), { "1": ["demo-team-asha"] }, users)).toThrow(/not a reviewer/);
    expect(() => setAssignments(p, ctx("admin"), { "2": [] }, users)).toThrow(/at least one reviewer/);
    p = setAssignments(p, ctx("admin"), { "1": ["demo-domain"] }, users);
    expect(p.status).toBe("stage2");
  });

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
    const p = createProject(ctx("team-asha"), { name: "x", description: "y" }, { "1": ["r1"], "2": ["r2"], "3": ["r3"] });
    expect(beginAnalysis({ ...p, pendingUploadKey: "uploads/a/v1/a.py" }, { key: "uploads/a/v1/other.py", name: "other.py", size: 1 }, NOW)).toBeNull();
  });
});
