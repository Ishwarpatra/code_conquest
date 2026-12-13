import { describe, expect, it } from "vitest";
import { inlineDispatch } from "../src/audit/ai-tasks";
import { HeuristicAnalyzer } from "../src/audit/analyzer";
import { createAuditApi } from "../src/audit/api";
import { runPipeline } from "../src/audit/pipeline";
import { MemoryFileStorage } from "../src/audit/storage";
import { MemoryAuditStore } from "../src/audit/store";
import { createHandler } from "../src/handler";
import type { ItemRepository } from "../src/repository";
import { event, parse, sample } from "./audit-helpers";

const noItems: ItemRepository = { list: async () => [], get: async () => undefined, create: async () => undefined, delete: async () => false };
const FILE = "good-demand-forecast.ipynb";

function setup() {
  const store = new MemoryAuditStore();
  const storage = new MemoryFileStorage();
  let n = 0;
  const newId = () => `id-${++n}`;
  const deps = { store, storage, analyzer: new HeuristicAnalyzer(), now: () => new Date().toISOString(), newId };
  const audit = createAuditApi({ store, storage, authMode: "demo", newId, dispatch: inlineDispatch(deps) });
  const handler = createHandler(noItems, { audit });
  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const res = await handler(event(method, path, { demoUser: as, body }));
    return { status: res.statusCode, body: parse<any>(res) };
  };

  /** Upload → insights → AI Judge → fast track. Returns the project once the AI has scored it. */
  async function aiScored(humanReview?: boolean) {
    const created = await call("demo-team-asha", "POST", "/projects", {
      name: "Demand forecast",
      description: "Weekly store demand forecast for supply planners.",
      fileName: FILE,
      fileSize: 2000,
      ...(humanReview === undefined ? {} : { humanReview }),
    });
    const id: string = created.body.project.id;
    const bytes = sample(FILE);
    const ticket = created.body.upload as { fields: Record<string, string> };
    expect(storage.acceptUpload(ticket.fields.token!, ticket.fields.key!, bytes)).toEqual({ ok: true });
    await runPipeline(deps, ticket.fields.key!, bytes.length);
    let p = (await call("demo-team-asha", "POST", `/projects/${id}/advance`, {})).body.project;
    const answers = p.questions.map((q: { id: string }) => ({ questionId: q.id, answer: "A full, specific answer from the team." }));
    p = (await call("demo-team-asha", "POST", `/projects/${id}/answers`, { answers })).body.project;
    expect(p.status).toBe("judge_approved");
    p = (await call("demo-team-asha", "POST", `/projects/${id}/advance`, {})).body.project;
    return { id, p };
  }

  return { call, aiScored };
}

describe("optional human review", () => {
  it("is on by default: the AI score waits for a human, and the evidence page stays locked", async () => {
    const { call, aiScored } = setup();
    const { id, p } = await aiScored();
    expect(p).toMatchObject({ status: "awaiting_human", humanReview: true });
    expect(p.score.total).toBeGreaterThan(0);

    const share = await call("demo-team-asha", "PUT", `/projects/${id}/share`);
    expect(share.status).toBe(409);
    expect(share.body.error).toBe("share_not_ready");

    const queue = (await call("demo-domain", "GET", "/projects")).body.projects;
    expect(queue.find((x: { id: string }) => x.id === id)).toMatchObject({ status: "awaiting_human", awaitingMe: true });
    const own = (await call("demo-team-asha", "GET", "/projects")).body.projects;
    expect(own.find((x: { id: string }) => x.id === id)).toMatchObject({ awaitingMe: false });
  });

  it("lets a reviewer accept, which makes the score final and the page shareable", async () => {
    const { call, aiScored } = setup();
    const { id } = await aiScored();

    expect((await call("demo-team-asha", "POST", `/projects/${id}/human-review`, { decision: "accept" })).status).toBe(403);

    const res = await call("demo-domain", "POST", `/projects/${id}/human-review`, { decision: "accept" });
    expect(res.status).toBe(200);
    expect(res.body.project).toMatchObject({ status: "scored", humanDecision: { decision: "accepted", reviewerName: "Meera Iyer" } });
    expect((await call("demo-team-asha", "PUT", `/projects/${id}/share`)).status).toBe(200);

    const again = await call("demo-legal", "POST", `/projects/${id}/human-review`, { decision: "accept" });
    expect(again.status).toBe(409);
  });

  it("lets a reviewer send it back with a reason, and the team can upload a new version", async () => {
    const { call, aiScored } = setup();
    const { id } = await aiScored();

    const noReason = await call("demo-admin", "POST", `/projects/${id}/human-review`, { decision: "reject" });
    expect(noReason.status).toBe(400);

    const res = await call("demo-admin", "POST", `/projects/${id}/human-review`, { decision: "reject", comment: "Add a held-out test week." });
    expect(res.body.project).toMatchObject({ status: "rejected", humanDecision: { decision: "rejected", comment: "Add a held-out test week." } });

    const next = await call("demo-team-asha", "POST", `/projects/${id}/versions`, { fileName: FILE, fileSize: 2000 });
    expect(next.status).toBe(201);
    expect(next.body.project.humanDecision).toBeUndefined();
  });

  it("can be switched off by the team, and then the AI score is final straight away", async () => {
    const { aiScored } = setup();
    const { p } = await aiScored(false);
    expect(p).toMatchObject({ status: "scored", humanReview: false });
  });
});
