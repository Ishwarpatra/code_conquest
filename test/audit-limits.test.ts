import { describe, expect, it } from "vitest";
import { createAuditApi } from "../src/audit/api";
import { MemoryFileStorage } from "../src/audit/storage";
import { MemoryAuditStore } from "../src/audit/store";
import { createHandler } from "../src/handler";
import type { Limits } from "../src/audit/limits";
import type { ItemRepository } from "../src/repository";
import { event, parse } from "./audit-helpers";

const noItems: ItemRepository = { list: async () => [], get: async () => undefined, create: async () => undefined, delete: async () => false };
const FILE = "good-demand-forecast.ipynb";

function setup(limits: Partial<Limits>) {
  const store = new MemoryAuditStore();
  const clock = { ms: Date.parse("2026-12-13T10:00:00Z") };
  let n = 0;
  const newId = () => `id${++n}x${"abcdef0123456789"[n % 16]}`;
  const audit = createAuditApi({ store, storage: new MemoryFileStorage(), authMode: "demo", newId, now: () => new Date(clock.ms), limits });
  const handler = createHandler(noItems, { audit });
  const call = async (as: string | undefined, method: string, path: string, body?: unknown) => {
    const res = await handler(event(method, path, { ...(as ? { demoUser: as } : {}), body }));
    return { status: res.statusCode, headers: (res.headers ?? {}) as Record<string, string>, body: parse<any>(res) };
  };
  const submit = (as = "demo-team-asha") => call(as, "POST", "/projects", { name: "Forecast", description: "Made-up shop forecast.", fileName: FILE, fileSize: 2000 });
  return { call, submit, clock };
}

describe("daily submission limit (protects the Bedrock bill)", () => {
  it("refuses the submission after the limit, with a Retry-After header", async () => {
    const { submit } = setup({ submissionsPerDay: 2 });
    expect((await submit()).status).toBe(201);
    expect((await submit()).status).toBe(201);
    const third = await submit();
    expect(third.status).toBe(429);
    expect(third.body.error).toBe("rate_limited");
    expect(Number(third.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("counts each user separately and resets the next day", async () => {
    const { submit, clock } = setup({ submissionsPerDay: 1 });
    expect((await submit("demo-team-asha")).status).toBe(201);
    expect((await submit("demo-team-asha")).status).toBe(429);
    // Another student is not affected by Asha's usage.
    const other = await submit("demo-team-vikram");
    expect(other.status).not.toBe(429);
    clock.ms += 24 * 60 * 60 * 1000;
    expect((await submit("demo-team-asha")).status).toBe(201);
  });

  it("does not use up the allowance on an invalid request", async () => {
    const { call, submit } = setup({ submissionsPerDay: 1 });
    const bad = await call("demo-team-asha", "POST", "/projects", { name: "x", description: "y", fileName: "virus.exe", fileSize: 10 });
    expect(bad.status).toBe(400);
    expect((await submit()).status).toBe(201);
  });
});

describe("per-user write limit", () => {
  it("slows down rapid changes but still lets people read", async () => {
    const { call, clock } = setup({ writesPerMinute: 3 });
    for (let i = 0; i < 3; i++) expect((await call("demo-team-asha", "PUT", "/me", { name: `Asha ${i}` })).status).toBe(200);
    const blocked = await call("demo-team-asha", "PUT", "/me", { name: "Asha again" });
    expect(blocked.status).toBe(429);
    expect((await call("demo-team-asha", "GET", "/me")).status).toBe(200);
    clock.ms += 60_000;
    expect((await call("demo-team-asha", "PUT", "/me", { name: "Asha later" })).status).toBe(200);
  });
});

describe("anonymous evidence page limit", () => {
  it("limits one visitor and returns the same not-found for a bad link until then", async () => {
    const { call } = setup({ publicViewsPerMinute: 2 });
    const bad = "/public/evidence/not-a-real-link.abc";
    expect((await call(undefined, "GET", bad)).status).toBe(404);
    expect((await call(undefined, "GET", bad)).status).toBe(404);
    const limited = await call(undefined, "GET", bad);
    expect(limited.status).toBe(429);
    expect(limited.headers["retry-after"]).toBeDefined();
  });
});

describe("caps on stored work", () => {
  it("stops a student owning more than the project limit", async () => {
    const { submit } = setup({ projectsPerOwner: 2 });
    expect((await submit()).status).toBe(201);
    expect((await submit()).status).toBe(201);
    const third = await submit();
    expect(third.status).toBe(409);
    expect(third.body.error).toBe("project_limit");
  });
});
