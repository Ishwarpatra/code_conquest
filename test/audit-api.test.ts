import { describe, expect, it } from "vitest";
import { HeuristicAnalyzer } from "../src/audit/analyzer";
import { createAuditApi } from "../src/audit/api";
import { STAGE_INFO } from "../src/audit/model";
import { runPipeline } from "../src/audit/pipeline";
import { MemoryFileStorage } from "../src/audit/storage";
import { MemoryAuditStore } from "../src/audit/store";
import { createHandler } from "../src/handler";
import type { ItemRepository } from "../src/repository";
import { event, parse, sample } from "./audit-helpers";

const noItems: ItemRepository = { list: async () => [], get: async () => undefined, create: async () => undefined, delete: async () => false };

function setup(authMode: "demo" | "cognito" = "demo") {
  const store = new MemoryAuditStore();
  const storage = new MemoryFileStorage();
  let n = 0;
  const newId = () => `id-${++n}`;
  const audit = createAuditApi({ store, storage, authMode, newId });
  const handler = createHandler(noItems, { audit });
  const deps = { store, storage, analyzer: new HeuristicAnalyzer(), now: () => new Date().toISOString(), newId };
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
  return { call, upload, handler };
}

describe("audit API: the demo script end to end", () => {
  it("upload → AI finding → answers → fix → three stages → score → report", async () => {
    const { call, upload } = setup();

    // 1. The team uploads a notebook with a deliberate weakness.
    const created = await call("demo-team-asha", "POST", "/projects", {
      name: "Credit limit scoring",
      description: "Predicts repayment to set starting credit limits. Reported accuracy: 94%.",
      fileName: "fixable-credit-scoring-v1.ipynb",
      fileSize: 2000,
    });
    expect(created.status).toBe(201);
    expect(created.body.project.status).toBe("awaiting_upload");
    expect(created.body.project.pendingUploadKey).toBeUndefined();
    const id = created.body.project.id;
    await upload(created.body.upload, "fixable-credit-scoring-v1.ipynb");

    // 2. The AI finds it and the Judge asks questions.
    let p = (await call("demo-team-asha", "GET", `/projects/${id}`)).body.project;
    expect(p.status).toBe("questions");
    expect(p.progress).toBe(100);
    expect(p.findings.map((f: { title: string }) => f.title)).toContain("Accuracy is reported on the training data only");
    expect(p.insights.conflicts[0].claim).toMatch(/94%/);

    // 3. The team answers.
    const answers = p.questions.map((q: { id: string }) => ({ questionId: q.id, answer: "We'll fix the evaluation." }));
    p = (await call("demo-team-asha", "POST", `/projects/${id}/answers`, { answers })).body.project;
    expect(p.status).toBe("stage1");

    // 4. Stage 1 asks for the fix; the team uploads v2.
    const fixes = await call("demo-domain", "POST", `/projects/${id}/reviews`, { stage: 1, decision: "fixes", fixes: ["Report accuracy on a hold-out set"] });
    expect(fixes.body.project.status).toBe("fixes_needed");
    const v2 = await call("demo-team-asha", "POST", `/projects/${id}/versions`, { fileName: "fixable-credit-scoring-v2.ipynb", fileSize: 2000 });
    expect(v2.status).toBe(201);
    expect(v2.body.project.version).toBe(2);
    await upload(v2.body.upload, "fixable-credit-scoring-v2.ipynb");
    p = (await call("demo-team-asha", "GET", `/projects/${id}`)).body.project;
    expect(p.findings.filter((f: { version: number; severity: string }) => f.version === 2 && f.severity === "high")).toEqual([]);
    p = (await call("demo-team-asha", "POST", `/projects/${id}/answers`, { answers: p.questions.filter((q: { version: number }) => q.version === 2).map((q: { id: string }) => ({ questionId: q.id, answer: "Hold-out accuracy is 87%." })) })).body.project;
    expect(p.status).toBe("stage1");

    // 5. All three stages.
    const checklist = (stage: 1 | 2 | 3) => Object.fromEntries(STAGE_INFO[stage].checklist.map((item) => [item.id, true]));
    for (const who of ["demo-domain", "demo-privacy"]) await call(who, "POST", `/projects/${id}/reviews`, { stage: 1, decision: "pass", checklist: checklist(1) });
    for (const who of ["demo-legal", "demo-ethics"]) await call(who, "POST", `/projects/${id}/reviews`, { stage: 2, decision: "accept", checklist: checklist(2) });
    const r = { feasibility: 8, value: 7, validity: 6, privacy: 9, ethics: 8 };
    await call("demo-caio", "POST", `/projects/${id}/reviews`, { stage: 3, decision: "score", ratings: r, checklist: checklist(3) });
    const last = await call("demo-advisor", "POST", `/projects/${id}/reviews`, { stage: 3, decision: "score", ratings: r, checklist: checklist(3), comment: "Good to launch." });
    expect(last.body.project).toMatchObject({ status: "scored", score: { total: 75, band: "approved" } });

    // 6. The report collects everything.
    const report = (await call("demo-team-asha", "GET", `/projects/${id}/report`)).body.report;
    expect(report.score.total).toBe(75);
    expect(report.decisions).toHaveLength(7);
    expect((await call("demo-team-asha", "GET", `/projects/${id}`)).body.project.audit).toEqual([]);
    expect(new Set(report.audit.map((a: { id: string }) => a.id)).size).toBe(report.audit.length);
    expect(report.audit.map((a: { action: string }) => a.action)).toEqual(expect.arrayContaining(["created", "uploaded", "analysed", "answered", "fixes_needed", "new_version", "decision", "scored"]));
  });
});

describe("audit API: rules and access", () => {
  it("requires a known demo user in demo mode", async () => {
    const { handler } = setup();
    expect(parse(await handler(event("GET", "/me")))).toMatchObject({ error: "demo_user_required" });
    expect(parse(await handler(event("GET", "/me", { demoUser: "nobody" })))).toMatchObject({ error: "unknown_demo_user" });
    expect(parse<any>(await handler(event("GET", "/me", { demoUser: "demo-legal" }))).user).toMatchObject({ role: "reviewer", stages: [2] });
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

  it("uses Cognito claims and the admin group in Cognito mode", async () => {
    const { handler } = setup("cognito");
    const me = parse<any>(await handler(event("GET", "/me", { claims: { sub: "abc", "cognito:groups": "[admin]" } })));
    expect(me.user).toMatchObject({ id: "abc", role: "admin" });
    const anon = parse<any>(await handler(event("GET", "/me", { demoUser: "demo-admin" })));
    expect(anon.error).toBe("unauthorized");
    const renamed = parse<any>(await handler(event("PUT", "/me", { claims: { sub: "abc" }, body: { name: "Ira" } })));
    expect(renamed.user.name).toBe("Ira");
  });

  it("revokes stored admin access when the Cognito admin claim disappears", async () => {
    const { handler } = setup("cognito");
    const elevated = parse<any>(await handler(event("GET", "/me", { claims: { sub: "revoked-admin", "cognito:groups": "[admin]" } })));
    expect(elevated.user.role).toBe("admin");
    const revoked = parse<any>(await handler(event("GET", "/me", { claims: { sub: "revoked-admin" } })));
    expect(revoked.user.role).toBe("reviewer");
    expect(parse<any>(await handler(event("GET", "/me", { claims: { sub: "revoked-admin" } }))).user.role).toBe("reviewer");
  });
});
