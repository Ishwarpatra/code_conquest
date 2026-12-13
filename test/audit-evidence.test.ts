import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { HeuristicAnalyzer } from "../src/audit/analyzer";
import { createAuditApi } from "../src/audit/api";
import { inlineDispatch } from "../src/audit/ai-tasks";
import { runPipeline } from "../src/audit/pipeline";
import { MemoryFileStorage } from "../src/audit/storage";
import { MemoryAuditStore } from "../src/audit/store";
import { createHandler } from "../src/handler";
import type { ItemRepository } from "../src/repository";
import { event, parse, sample } from "./audit-helpers";

const noItems: ItemRepository = { list: async () => [], get: async () => undefined, create: async () => undefined, delete: async () => false };
const FILE = "good-demand-forecast.ipynb";
const REVIEWER_COMMENT = "PRIVATE-REVIEWER-COMMENT-7731";
const TEAM_ANSWER = "PRIVATE-TEAM-ANSWER-4410";

function setup() {
  const store = new MemoryAuditStore();
  const storage = new MemoryFileStorage();
  let n = 0;
  const newId = () => `id${++n}x${"abcdef0123456789"[n % 16]}`;
  const deps = { store, storage, analyzer: new HeuristicAnalyzer(), now: () => new Date().toISOString(), newId };
  const audit = createAuditApi({ store, storage, authMode: "demo", newId, dispatch: inlineDispatch(deps) });
  const handler = createHandler(noItems, { audit });
  const call = async (as: string | undefined, method: string, path: string, body?: unknown) => {
    const res = await handler(event(method, path, { ...(as ? { demoUser: as } : {}), body }));
    return { status: res.statusCode, headers: res.headers ?? {}, raw: res.body ?? "", body: parse<any>(res) };
  };

  /** Takes a project through the AI Judge (fast track) and a human reviewer's acceptance to "scored". */
  async function scoredProject(opts: { description?: string } = {}) {
    const created = await call("demo-team-asha", "POST", "/projects", {
      name: "Demand forecast",
      description: opts.description ?? "Forecasts weekly demand for a made-up shop.",
      fileName: FILE,
      fileSize: 2000,
    });
    const id: string = created.body.project.id;
    const bytes = sample(FILE);
    const ticket = created.body.upload as { fields: Record<string, string> };
    expect(storage.acceptUpload(ticket.fields.token!, ticket.fields.key!, bytes)).toEqual({ ok: true });
    await runPipeline(deps, ticket.fields.key!, bytes.length);

    const must = async (as: string, method: string, path: string, body?: unknown) => {
      const res = await call(as, method, path, body);
      if (!res.body?.project) throw new Error(`${method} ${path} failed: ${res.status} ${res.raw}`);
      return res.body.project;
    };
    let p = await must("demo-team-asha", "POST", `/projects/${id}/advance`, {});
    expect(p.status).toBe("questions");
    const answers = p.questions.map((q: { id: string }) => ({ questionId: q.id, answer: `${TEAM_ANSWER} A full, specific answer from the team.` }));
    p = await must("demo-team-asha", "POST", `/projects/${id}/answers`, { answers });
    expect(p.status).toBe("judge_approved");
    p = await must("demo-team-asha", "POST", `/projects/${id}/advance`, {});
    if (p.status === "council_questions") {
      const councilAnswers = p.council.questions.map((q: { id: string }) => ({ questionId: q.id, answer: `${TEAM_ANSWER} A full, specific answer from the team.` }));
      p = await must("demo-team-asha", "POST", `/projects/${id}/council/answers`, { answers: councilAnswers });
    }
    expect(p.status).toBe("awaiting_human");
    p = await must("demo-domain", "POST", `/projects/${id}/human-review`, { decision: "accept", comment: REVIEWER_COMMENT });
    expect(p.status).toBe("scored");
    return { id, bytes };
  }

  return { call, store, scoredProject };
}

describe("public evidence page", () => {
  it("cannot be switched on before the project is scored", async () => {
    const { call } = setup();
    const created = await call("demo-team-asha", "POST", "/projects", { name: "Early", description: "Not reviewed yet.", fileName: FILE, fileSize: 2000 });
    const id = created.body.project.id;

    const res = await call("demo-team-asha", "PUT", `/projects/${id}/share`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("share_not_ready");
  });

  it("shows a signed-off project to anyone with the link, without signing in", async () => {
    const { call, scoredProject } = setup();
    const { id, bytes } = await scoredProject();

    const shared = await call("demo-team-asha", "PUT", `/projects/${id}/share`);
    expect(shared.status).toBe(200);
    const token: string = shared.body.project.share.token;
    expect(token.startsWith(`${id}.`)).toBe(true);

    // No demo-user header and no JWT: a recruiter's browser.
    const page = await call(undefined, "GET", `/public/evidence/${encodeURIComponent(token)}`);
    expect(page.status).toBe(200);
    const e = page.body.evidence;
    expect(e.project).toMatchObject({ name: "Demand forecast", studentName: "Asha Rao", version: 1, fileName: FILE });
    expect(e.score).toMatchObject({ reviewers: 1 });
    expect(e.score.total).toBeGreaterThan(0);
    expect(e.signoffs.map((s: { stageTitle: string }) => s.stageTitle)).toEqual(["AI Judge", "Human review"]);
    expect(e.signoffs[1]).toMatchObject({ reviewerName: "Meera Iyer", decision: "accepted" });
    // The trust anchor: the hash of the very file that was reviewed.
    expect(e.project.fileSha256).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(e.ai.analyser).toBeTruthy();
    expect(page.headers["x-robots-tag"]).toContain("noindex");
    expect(page.headers["cache-control"]).toBe("no-store");
  });

  it("exposes only the allow-listed fields, never code, comments, answers or storage keys", async () => {
    const { call, scoredProject } = setup();
    const { id } = await scoredProject({ description: "Forecasts demand. Contact the team at maker@example.com for questions." });
    const token = (await call("demo-team-asha", "PUT", `/projects/${id}/share`)).body.project.share.token as string;

    const page = await call(undefined, "GET", `/public/evidence/${encodeURIComponent(token)}`);
    expect(page.status).toBe(200);

    expect(page.raw).not.toContain(REVIEWER_COMMENT);
    expect(page.raw).not.toContain(TEAM_ANSWER);
    expect(page.raw).not.toContain("maker@example.com");
    expect(page.raw).toContain("[MASKED_EMAIL]");
    for (const forbidden of ["uploads/", "pendingUploadKey", "ownerId", "\"excerpt\"", "\"audit\"", "assignments", "reviewerId", "demo-team-asha", token.split(".")[1]!]) {
      expect(page.raw, `public page must not contain "${forbidden}"`).not.toContain(forbidden);
    }
  });

  it("is the student's alone to switch on or off", async () => {
    const { call, scoredProject } = setup();
    const { id } = await scoredProject();

    // A reviewer and a different team can't switch it on; the other team can't even see the project.
    expect((await call("demo-caio", "PUT", `/projects/${id}/share`)).status).toBe(403);
    expect((await call("demo-team-vikram", "PUT", `/projects/${id}/share`)).status).toBe(404);
    expect((await call("demo-team-vikram", "DELETE", `/projects/${id}/share`)).status).toBe(404);
    expect((await call("demo-admin", "PUT", `/projects/${id}/share`)).status).toBe(403);
  });

  it("answers 404 identically for unknown, wrong-secret and revoked links", async () => {
    const { call, scoredProject } = setup();
    const { id } = await scoredProject();
    const token = (await call("demo-team-asha", "PUT", `/projects/${id}/share`)).body.project.share.token as string;

    const unknown = await call(undefined, "GET", "/public/evidence/not-a-real-token");
    const wrong = await call(undefined, "GET", `/public/evidence/${id}.${"0".repeat(token.length - id.length - 1)}`);
    const truncated = await call(undefined, "GET", `/public/evidence/${encodeURIComponent(token.slice(0, -1))}`);
    expect([unknown.status, wrong.status, truncated.status]).toEqual([404, 404, 404]);
    expect(wrong.raw).toBe(unknown.raw);
    expect(truncated.raw).toBe(unknown.raw);

    // Revoking works at once, and switching it on again issues a different link.
    expect((await call("demo-team-asha", "DELETE", `/projects/${id}/share`)).body.project.share).toBeUndefined();
    expect((await call(undefined, "GET", `/public/evidence/${encodeURIComponent(token)}`)).status).toBe(404);
    const again = (await call("demo-team-asha", "PUT", `/projects/${id}/share`)).body.project.share.token as string;
    expect(again).not.toBe(token);
    expect((await call(undefined, "GET", `/public/evidence/${encodeURIComponent(again)}`)).status).toBe(200);
    expect((await call(undefined, "GET", `/public/evidence/${encodeURIComponent(token)}`)).status).toBe(404);
  });

  it("stops serving a link whose version is no longer the signed-off one", async () => {
    const { call, store, scoredProject } = setup();
    const { id } = await scoredProject();
    const token = (await call("demo-team-asha", "PUT", `/projects/${id}/share`)).body.project.share.token as string;

    const stored = (await store.getProject(id))!;
    await store.saveProject({ ...stored, version: stored.version + 1 });

    expect((await call(undefined, "GET", `/public/evidence/${encodeURIComponent(token)}`)).status).toBe(404);
  });

  it("is idempotent: switching it on twice keeps the same link", async () => {
    const { call, scoredProject } = setup();
    const { id } = await scoredProject();
    const first = (await call("demo-team-asha", "PUT", `/projects/${id}/share`)).body.project.share.token;
    const second = (await call("demo-team-asha", "PUT", `/projects/${id}/share`)).body.project.share.token;
    expect(second).toBe(first);
  });
});
