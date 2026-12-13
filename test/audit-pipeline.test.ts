import { describe, expect, it } from "vitest";
import { HeuristicAnalyzer, type Analyzer } from "../src/audit/analyzer";
import { createProject } from "../src/audit/workflow";
import { runPipeline } from "../src/audit/pipeline";
import { MemoryFileStorage, uploadKey } from "../src/audit/storage";
import { MemoryAuditStore } from "../src/audit/store";

const NOW = "2026-12-13T10:00:00.000Z";
const secret = "sk-proj-abcdefghijklmnopqrstuvwx";

describe("analysis pipeline privacy boundary", () => {
  it("masks description secrets before analysis and judging, then deletes raw extracted text", async () => {
    const store = new MemoryAuditStore();
    const storage = new MemoryFileStorage();
    const observedDescriptions: string[] = [];
    const team = {
      id: "team-1",
      name: "Team Member",
      role: "team" as const,
      title: "",
      createdAt: NOW,
      updatedAt: NOW,
    };
    let id = 0;
    const newId = () => `id-${++id}`;
    const project = createProject({ actor: team, now: NOW, newId }, { name: "Privacy test", description: `No token should reach the model: ${secret}` });
    const key = uploadKey(project.id, 1, "main.py");
    await store.saveProject({ ...project, pendingUploadKey: key });
    storage.objects.set(key, new TextEncoder().encode("print('safe')"));

    class PrivacyTestAnalyzer extends HeuristicAnalyzer implements Analyzer {
      override readonly name = "privacy-test";
      override async analyse({ description }: { description: string }) {
        observedDescriptions.push(description);
        return { summary: "Test summary", strengths: [], findings: [], dropped: 0 };
      }
      override async judge({ description }: { description: string }) {
        observedDescriptions.push(description);
        return {
          logic: "Test logic",
          conflicts: [],
          questions: [
            { category: "validity" as const, question: "Was it tested?" },
            { category: "value" as const, question: "Who benefits?" },
          ],
        };
      }
    }
    const analyzer = new PrivacyTestAnalyzer();

    await runPipeline({ store, storage, analyzer, now: () => NOW, newId }, key, 13);

    expect(observedDescriptions).toHaveLength(2);
    expect(observedDescriptions.every((description) => !description.includes(secret))).toBe(true);
    expect(observedDescriptions.every((description) => description.includes("[MASKED_TOKEN]"))).toBe(true);
    expect(storage.objects.has(`work/${project.id}/v1/extracted.json`)).toBe(false);
    const scanned = await storage.getJson<{ description: string; scannerFindings: { evidence: { file: string } }[] }>(`work/${project.id}/v1/scanned.json`);
    expect(scanned.description).not.toContain(secret);
    expect(scanned.scannerFindings.some((finding) => finding.evidence.file === "project-description.txt")).toBe(true);
  });
});
