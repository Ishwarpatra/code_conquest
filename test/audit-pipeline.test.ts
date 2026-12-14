import { describe, expect, it } from "vitest";
import type { Analyzer } from "../src/audit/analyzer";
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
      stages: [],
      createdAt: NOW,
      updatedAt: NOW,
    };
    let id = 0;
    const newId = () => `id-${++id}`;
    const project = createProject(
      { actor: team, now: NOW, newId },
      { name: "Privacy test", description: `No token should reach the model: ${secret}` },
      { "1": ["r1"], "2": ["r2"], "3": ["r3"] },
    );
    const key = uploadKey(project.id, 1, "main.py");
    await store.saveProject({ ...project, pendingUploadKey: key });
    storage.objects.set(key, new TextEncoder().encode("print('safe')"));

    const analyzer: Analyzer = {
      name: "privacy-test",
      async analyse({ description }) {
        observedDescriptions.push(description);
        return { summary: "Test summary", strengths: [], findings: [], dropped: 0 };
      },
      async judge({ description }) {
        observedDescriptions.push(description);
        return {
          logic: "Test logic",
          conflicts: [],
          questions: [
            { category: "validity", question: "Was it tested?" },
            { category: "value", question: "Who benefits?" },
          ],
        };
      },
    };

    await runPipeline({ store, storage, analyzer, now: () => NOW, newId }, key, 13);

    expect(observedDescriptions).toHaveLength(2);
    expect(observedDescriptions.every((description) => !description.includes(secret))).toBe(true);
    expect(observedDescriptions.every((description) => description.includes("[MASKED_TOKEN]"))).toBe(true);
    expect(storage.objects.has(`work/${project.id}/v1/extracted.json`)).toBe(false);
    const scanned = await storage.getJson<{ description: string; scannerFindings: { evidence: { file: string } }[] }>(`work/${project.id}/v1/scanned.json`);
    expect(scanned.description).not.toContain(secret);
    expect(scanned.scannerFindings.some((finding) => finding.evidence.file === "project-description.txt")).toBe(true);
  });

  it("stops the workflow instead of publishing a report with incomplete analyzer coverage", async () => {
    const store = new MemoryAuditStore();
    const storage = new MemoryFileStorage();
    const team = {
      id: "team-coverage",
      name: "Team Member",
      role: "team" as const,
      title: "",
      stages: [],
      createdAt: NOW,
      updatedAt: NOW,
    };
    const newId = () => "coverage-id";
    const project = createProject(
      { actor: team, now: NOW, newId },
      { name: "Coverage test", description: "A small project." },
      { "1": ["r1"], "2": ["r2"], "3": ["r3"] },
    );
    const key = uploadKey(project.id, 1, "main.py");
    const bytes = new TextEncoder().encode("print('covered')");
    await store.saveProject({ ...project, pendingUploadKey: key });
    storage.objects.set(key, bytes);
    const analyzer: Analyzer = {
      name: "incomplete-coverage-test",
      async analyse() {
        return {
          summary: "Partial result.",
          strengths: [],
          findings: [],
          dropped: 0,
          coverage: { analysedFiles: [], truncatedFiles: [], skippedFiles: ["main.py"] },
        };
      },
      async judge() {
        throw new Error("The judge must not run after incomplete coverage.");
      },
    };

    await runPipeline({ store, storage, analyzer, now: () => NOW, newId }, key, bytes.length);

    const saved = await store.getProject(project.id);
    expect(saved?.status).toBe("attention");
    expect(saved?.failure).toContain("did not cover every extracted text file");
  });
});
