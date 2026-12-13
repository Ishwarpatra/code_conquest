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
      audit: [{ detail: "x".repeat(MAX_PROJECT_ITEM_BYTES) }],
    } as unknown as Project;

    await expect(store.saveProject(project)).rejects.toMatchObject<Partial<AuditError>>({
      statusCode: 409,
      code: "project_too_large",
    });
    expect(await store.getProject("p1")).toBeUndefined();
  });
});
