import { describe, expect, it } from "vitest";
import { inlineDispatch } from "../src/audit/ai-tasks";
import { HeuristicAnalyzer, type Analyzer } from "../src/audit/analyzer";
import { createAuditApi } from "../src/audit/api";
import { runPipeline } from "../src/audit/pipeline";
import { MemoryFileStorage } from "../src/audit/storage";
import { MemoryAuditStore } from "../src/audit/store";
import { createHandler } from "../src/handler";
import type { ItemRepository } from "../src/repository";
import { event, parse, sample } from "./audit-helpers";

const noItems: ItemRepository = { list: async () => [], get: async () => undefined, create: async () => undefined, delete: async () => false };

function setup(options: { authMode?: "demo" | "cognito"; analyzer?: Analyzer; dispatch?: boolean } = {}) {
  const authMode = options.authMode ?? "demo";
  const store = new MemoryAuditStore();
  const storage = new MemoryFileStorage();
  let n = 0;
  const newId = () => `id-${++n}`;
  const deps = { store, storage, analyzer: options.analyzer ?? new HeuristicAnalyzer(), now: () => new Date().toISOString(), newId };
  const audit = createAuditApi({ store, storage, authMode, newId, ...(options.dispatch === false ? {} : { dispatch: inlineDispatch(deps) }) });
  const handler = createHandler(noItems, { audit });
  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const res = await handler(event(method, path, { demoUser: as, body }));
    return { status: res.statusCode, body: parse<any>(res) };
  };
  /** Does what the browser and S3 do: post the file to the ticket, then S3 triggers the pipeline. */
  const upload = async (ticket: { fields: Record<string, string> }, file: string | Uint8Array) => {
    const bytes = typeof file === "string" ? sample(file) : file;
    const accepted = storage.acceptUpload(ticket.fields.token!, ticket.fields.key!, bytes);
    expect(accepted).toEqual({ ok: true });
    await runPipeline(deps, ticket.fields.key!, bytes.length);
  };
  const get = async (as: string, id: string) => (await call(as, "GET", `/projects/${id}`)).body.project;
  /** Insights → Judge → answers, returns the project after the judge decided. */
  const throughJudge = async (id: string, as = "demo-team-asha") => {
    let p = (await call(as, "POST", `/projects/${id}/advance`, {})).body.project;
    expect(p.status).toBe("questions");
    p = (await call(as, "POST", `/projects/${id}/answers`, { answers: p.questions.filter((q: { version: number }) => q.version === p.version).map((q: { id: string }) => ({ questionId: q.id, answer: "A full, specific answer from the team." })) })).body.project;
    return p;
  };
  return { call, upload, handler, get, throughJudge, store, deps };
}

describe("audit API: the demo script end to end", () => {
  it("upload → insights → judge rejects → fix → judge approves → council (3 phases) → score → report", async () => {
    const { call, upload, get, throughJudge } = setup();

    // 1. The team uploads a notebook with a deliberate weakness.
    const created = await call("demo-team-asha", "POST", "/projects", {
      name: "Credit limit scoring",
      description: "Predicts repayment to set starting credit limits. Reported accuracy: 94%.",
      fileName: "fixable-credit-scoring-v1.ipynb",
      fileSize: 2000,
      humanReview: false,
    });
    expect(created.status).toBe(201);
    expect(created.body.project.status).toBe("awaiting_upload");
    expect(created.body.project.pendingUploadKey).toBeUndefined();
    const id = created.body.project.id;
    await upload(created.body.upload, "fixable-credit-scoring-v1.ipynb");

    // 2. AI Insights finds it. Nothing moves on until the owner continues.
    let p = await get("demo-team-asha", id);
    expect(p.status).toBe("insights");
    expect(p.findings.map((f: { title: string }) => f.title)).toContain("Accuracy is reported on the training data only");
    expect(p.insights.conflicts[0].claim).toMatch(/94%/);
    expect(p.questions.map((q: { category: string }) => q.category)).toContain("alternatives");
    expect((await call("demo-team-asha", "POST", `/projects/${id}/answers`, { answers: [{ questionId: p.questions[0].id, answer: "x" }] })).body.error).toBe("answers_closed");

    // 3. The judge asks, the team answers, the judge rejects the unfixed version.
    p = await throughJudge(id);
    expect(p.status).toBe("rejected");
    expect(p.verdict).toMatchObject({ decision: "reject" });
    expect(p.verdict.reasons[0]).toMatch(/Accuracy is reported/);

    // 4. The team uploads the fix, and the judge approves it.
    const v2 = await call("demo-team-asha", "POST", `/projects/${id}/versions`, { fileName: "fixable-credit-scoring-v2.ipynb", fileSize: 2000 });
    expect(v2.body.project.version).toBe(2);
    await upload(v2.body.upload, "fixable-credit-scoring-v2.ipynb");
    p = await get("demo-team-asha", id);
    expect(p.status).toBe("insights");
    expect(p.findings.filter((f: { version: number; severity: string }) => f.version === 2 && f.severity === "high")).toEqual([]);
    p = await throughJudge(id);
    expect(p.status).toBe("judge_approved");
    expect(p.verdict).toMatchObject({ version: 2, decision: "approve" });
    expect(p.council.plan.tier).toBe("standard");
    const seatIds = p.council.plan.seats.map((s: { id: string }) => s.id);
    expect(seatIds).toEqual(expect.arrayContaining(["caio", "legal", "privacy", "qa", "sector"]));

    // 5. The owner convenes the council. Phase 1 runs and the council asks its own questions.
    p = (await call("demo-team-asha", "POST", `/projects/${id}/advance`, {})).body.project;
    expect(p.status).toBe("council_questions");
    expect(p.council.phase).toBe(2);
    expect(p.council.statements.map((s: { member: string }) => s.member).sort()).toEqual([...seatIds].sort());
    expect(p.council.questions.length).toBeGreaterThan(0);
    const judgeQuestions = p.questions.map((q: { question: string }) => q.question);
    expect(p.council.questions.some((q: { question: string }) => judgeQuestions.includes(q.question))).toBe(false);

    // Judge questions are closed; council questions are answered on their own route.
    expect((await call("demo-team-asha", "POST", `/projects/${id}/answers`, { answers: [{ questionId: p.questions[0].id, answer: "x" }] })).body.error).toBe("answers_closed");
    expect((await call("demo-team-vikram", "POST", `/projects/${id}/council/answers`, { answers: [] })).status).toBe(404);
    expect((await call("demo-legal", "POST", `/projects/${id}/council/answers`, { answers: [{ questionId: p.council.questions[0].id, answer: "x" }] })).status).toBe(403);

    // 6. The team answers; phase 3 debates and scores.
    p = (await call("demo-team-asha", "POST", `/projects/${id}/council/answers`, { answers: p.council.questions.map((q: { id: string }) => ({ questionId: q.id, answer: "We have a documented process for that." })) })).body.project;
    expect(p.status).toBe("scored");
    expect(p.score.reviewers).toBe(seatIds.length);
    expect(p.council.stances).toHaveLength(seatIds.length);
    expect(p.council.debate.length).toBeGreaterThan(0);
    expect(p.council.summary).toMatch(/approve|conditional|against/);
    // The fixed version has no open findings, so nothing needs to travel with the score.
    expect(p.council.conditions).toEqual([]);

    // 7. The report collects everything.
    const report = (await call("demo-team-asha", "GET", `/projects/${id}/report`)).body.report;
    expect(report.score.total).toBe(p.score.total);
    expect(report.verdict).toMatchObject({ decision: "approve" });
    expect(report.council.stances).toHaveLength(seatIds.length);
    expect(report.audit.map((a: { action: string }) => a.action)).toEqual(
      expect.arrayContaining(["created", "uploaded", "analysed", "judge_started", "answered", "verdict", "new_version", "council_convened", "council_discussed", "council_answered", "scored"]),
    );
  });

  it("takes the fast track for a small clean project, and lets the owner convene a council anyway", async () => {
    const { call, upload, get, throughJudge } = setup();
    const create = async () => {
      const created = await call("demo-team-asha", "POST", "/projects", { name: "Demand forecast", description: "Weekly store demand forecast for supply planners.", fileName: "good-demand-forecast.ipynb", fileSize: 2000, humanReview: false });
      await upload(created.body.upload, "good-demand-forecast.ipynb");
      return created.body.project.id as string;
    };

    const id = await create();
    let p = await throughJudge(id);
    expect(p.status).toBe("judge_approved");
    expect(p.council.plan.tier).toBe("fast");
    p = (await call("demo-team-asha", "POST", `/projects/${id}/advance`, {})).body.project;
    expect(p).toMatchObject({ status: "scored", score: { reviewers: 1 } });
    expect(p.council.statements).toEqual([]);

    const again = await create();
    await throughJudge(again);
    p = (await call("demo-team-asha", "POST", `/projects/${again}/advance`, { convene: true })).body.project;
    expect(p.status).toBe("council_questions");
    expect(await get("demo-team-asha", again)).toMatchObject({ status: "council_questions" });
  });

  it("answers a fix request with a short suggestion, and only for the project's own findings", async () => {
    const { call, upload } = setup();
    const created = await call("demo-team-asha", "POST", "/projects", { name: "Credit", description: "Predicts repayment. Reported accuracy: 94%.", fileName: "fixable-credit-scoring-v1.ipynb", fileSize: 2000 });
    const id = created.body.project.id;
    await upload(created.body.upload, "fixable-credit-scoring-v1.ipynb");
    const p = (await call("demo-team-asha", "GET", `/projects/${id}`)).body.project;
    const finding = p.findings.find((f: { severity: string }) => f.severity === "high");

    const res = await call("demo-team-asha", "POST", `/projects/${id}/findings/${finding.id}/suggest`);
    expect(res.status).toBe(200);
    const suggestion = res.body.project.findings.find((f: { id: string }) => f.id === finding.id).suggestion;
    expect(suggestion).toMatchObject({ status: "done" });
    expect(suggestion.after).toMatch(/train_test_split/);

    expect((await call("demo-team-vikram", "POST", `/projects/${id}/findings/${finding.id}/suggest`)).status).toBe(404);
    expect((await call("demo-team-asha", "POST", `/projects/${id}/findings/nope/suggest`)).status).toBe(404);
  });

  it("shows a failed AI step to the owner, who can retry it", async () => {
    let failures = 1;
    class Flaky extends HeuristicAnalyzer {
      override async verdict(input: Parameters<HeuristicAnalyzer["verdict"]>[0]) {
        if (failures-- > 0) throw new Error("Model unavailable");
        return super.verdict(input);
      }
    }
    const { call, upload, get, throughJudge } = setup({ analyzer: new Flaky() });
    const created = await call("demo-team-asha", "POST", "/projects", { name: "Forecast", description: "Weekly forecast.", fileName: "good-demand-forecast.ipynb", fileSize: 2000 });
    const id = created.body.project.id;
    await upload(created.body.upload, "good-demand-forecast.ipynb");

    let p = await throughJudge(id);
    expect(p.status).toBe("judging");
    expect(p.aiError).toMatch(/Model unavailable/);
    expect((await call("demo-legal", "POST", `/projects/${id}/retry`)).status).toBe(403);

    p = (await call("demo-team-asha", "POST", `/projects/${id}/retry`)).body.project;
    expect(p.status).toBe("judge_approved");
    expect(p.aiError).toBeUndefined();
    expect((await get("demo-team-asha", id)).status).toBe("judge_approved");
    expect((await call("demo-team-asha", "POST", `/projects/${id}/retry`)).body.error).toBe("not_ready");
  });

  it("tells the owner when AI steps are not configured instead of hanging", async () => {
    const { call, upload, throughJudge } = setup({ dispatch: false });
    const created = await call("demo-team-asha", "POST", "/projects", { name: "Forecast", description: "Weekly forecast.", fileName: "good-demand-forecast.ipynb", fileSize: 2000 });
    await upload(created.body.upload, "good-demand-forecast.ipynb");
    const p = await throughJudge(created.body.project.id);
    expect(p.status).toBe("judging");
    expect(p.aiError).toMatch(/not configured/);
  });

  it("marks reviewers' own awaiting state only for the owner", async () => {
    const { call, upload } = setup();
    const created = await call("demo-team-asha", "POST", "/projects", { name: "Forecast", description: "Weekly forecast.", fileName: "good-demand-forecast.ipynb", fileSize: 2000 });
    await upload(created.body.upload, "good-demand-forecast.ipynb");
    expect((await call("demo-team-asha", "GET", "/projects")).body.projects[0]).toMatchObject({ status: "insights", awaitingMe: true });
    expect((await call("demo-legal", "GET", "/projects")).body.projects[0]).toMatchObject({ awaitingMe: false });
  });
});

describe("audit API: rules and access", () => {
  it("requires a known demo user in demo mode", async () => {
    const { handler } = setup();
    expect(parse(await handler(event("GET", "/me")))).toMatchObject({ error: "demo_user_required" });
    expect(parse(await handler(event("GET", "/me", { demoUser: "nobody" })))).toMatchObject({ error: "unknown_demo_user" });
    expect(parse<any>(await handler(event("GET", "/me", { demoUser: "demo-legal" }))).user).toMatchObject({ role: "reviewer" });
  });

  it("serves public config without a user", async () => {
    const { handler } = setup();
    const res = parse<any>(await handler(event("GET", "/config")));
    expect(res.authMode).toBe("demo");
    expect(res.criteria.map((c: { weight: number }) => c.weight)).toEqual([25, 25, 20, 15, 15]);
  });

  it("validates uploads before handing out a link", async () => {
    const { call } = setup();
    const base = { name: "x", description: "y" };
    expect((await call("demo-team-asha", "POST", "/projects", { ...base, fileName: "malware.exe", fileSize: 10 })).body.error).toBe("unsupported_file_type");
    expect((await call("demo-team-asha", "POST", "/projects", { ...base, fileName: "a.zip", fileSize: 999_999_999 })).body.error).toBe("file_too_large");
    expect((await call("demo-team-asha", "POST", "/projects", { name: "", description: "y", fileName: "a.py", fileSize: 1 })).body.error).toBe("invalid_request");
    expect((await call("demo-legal", "POST", "/projects", { ...base, fileName: "a.py", fileSize: 1 })).status).toBe(403);
  });

  it("keeps teams out of each other's projects", async () => {
    const { call } = setup();
    const created = await call("demo-team-asha", "POST", "/projects", { name: "Mine", description: "d", fileName: "a.py", fileSize: 5 });
    const id = created.body.project.id;
    expect((await call("demo-team-vikram", "GET", `/projects/${id}`)).status).toBe(404);
    expect((await call("demo-team-vikram", "GET", "/projects")).body.projects).toEqual([]);
    expect((await call("demo-legal", "GET", "/projects")).body.projects).toHaveLength(1);
    expect((await call("demo-team-vikram", "GET", "/users")).status).toBe(403);
  });

  it("marks a broken upload for attention with a clear message", async () => {
    const { call, upload } = setup();
    const created = await call("demo-team-asha", "POST", "/projects", { name: "Broken", description: "d", fileName: "broken.zip", fileSize: 10 });
    await upload(created.body.upload, new TextEncoder().encode("this is not a zip file"));
    const p = (await call("demo-team-asha", "GET", `/projects/${created.body.project.id}`)).body.project;
    expect(p.status).toBe("attention");
    expect(p.failure).toMatch(/could not be read/);
    // The team can try again with a new version.
    expect((await call("demo-team-asha", "POST", `/projects/${p.id}/versions`, { fileName: "fixed.zip", fileSize: 10 })).status).toBe(201);
  });

  it("no longer has human review routes", async () => {
    const { call } = setup();
    const created = await call("demo-team-asha", "POST", "/projects", { name: "Mine", description: "d", fileName: "a.py", fileSize: 5 });
    const id = created.body.project.id;
    expect((await call("demo-legal", "POST", `/projects/${id}/reviews`, { stage: 1, decision: "pass" })).status).toBe(404);
    expect((await call("demo-admin", "PUT", `/projects/${id}/assignments`, {})).status).toBe(404);
  });

  it("uses Cognito claims and the admin group in Cognito mode", async () => {
    const { handler } = setup({ authMode: "cognito" });
    const me = parse<any>(await handler(event("GET", "/me", { claims: { sub: "abc", "cognito:groups": "[admin]" } })));
    expect(me.user).toMatchObject({ id: "abc", role: "admin" });
    const anon = parse<any>(await handler(event("GET", "/me", { demoUser: "demo-admin" })));
    expect(anon.error).toBe("unauthorized");
    const renamed = parse<any>(await handler(event("PUT", "/me", { claims: { sub: "abc" }, body: { name: "Ira" } })));
    expect(renamed.user.name).toBe("Ira");
  });
});
