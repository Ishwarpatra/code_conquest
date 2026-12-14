import { describe, expect, it } from "vitest";
import { AuditError } from "../src/audit/errors";
import type { Project } from "../src/audit/model";
import { MAX_PROJECT_ITEM_BYTES, MemoryAuditStore } from "../src/audit/store";

describe("DynamoDB project item safety margin", () => {
  it("rejects projects over the conservative 350 KiB record cap", async () => {
    const store = new MemoryAuditStore();
    const project = {
      id: "p1",
      updatedAt: "2026-12-13T10:00:00.000Z",
      rev: 0,
      findings: [{ title: "x".repeat(MAX_PROJECT_ITEM_BYTES) }],
    } as unknown as Project;

    await expect(store.saveProject(project)).rejects.toMatchObject<Partial<AuditError>>({
      statusCode: 409,
      code: "project_too_large",
    });
    expect(await store.getProject("p1")).toBeUndefined();
  });

  it("keeps an unbounded audit history outside the mutable project snapshot", async () => {
    const store = new MemoryAuditStore();
    const project = {
      id: "p1",
      updatedAt: "2026-12-13T10:00:00.000Z",
      rev: 0,
      audit: Array.from({ length: 301 }, (_, index) => ({
        id: `event-${index}`,
        at: `2026-12-13T10:${String(Math.floor(index / 60)).padStart(2, "0")}:${String(index % 60).padStart(2, "0")}.000Z`,
        actorId: "u1",
        actorName: "User",
        action: "updated",
        detail: `Event ${index}`,
      })),
    } as unknown as Project;

    const saved = await store.saveProject(project);

    expect(saved.audit).toEqual([]);
    expect((await store.getProject("p1"))?.audit).toEqual([]);
    expect(await store.getAuditEvents("p1")).toHaveLength(301);
    expect((await store.getAuditEvents("p1"))[0]).toMatchObject({ id: "event-0", detail: "Event 0" });
    expect((await store.getAuditEvents("p1"))[300]).toMatchObject({ id: "event-300", detail: "Event 300" });
  });
});
