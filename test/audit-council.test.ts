import { describe, expect, it } from "vitest";
import { MAX_SEATS, planCouncil, shuffle, SIZING } from "../src/audit/council";
import type { Finding, MemberId, Project } from "../src/audit/model";

const NOW = "2026-12-13T10:00:00.000Z";

function finding(partial: Partial<Finding> & Pick<Finding, "title">): Finding {
  return {
    id: partial.title,
    version: 1,
    severity: "low",
    category: "quality",
    evidence: { file: "a.py" },
    fix: "Fix it.",
    source: "ai",
    status: "open",
    ...partial,
  };
}

function project(options: { files?: string[]; bytes?: number; description?: string; findings?: Finding[]; skipped?: number; truncated?: number } = {}): Project {
  const files = options.files ?? ["model.ipynb"];
  return {
    id: "p1",
    name: "Demand forecast",
    description: options.description ?? "Weekly forecast for supply planners.",
    ownerId: "o",
    ownerName: "Owner",
    version: 1,
    status: "judge_approved",
    progress: 100,
    progressLabel: "",
    file: { key: "k", name: "x.zip", size: options.bytes ?? 2_000 },
    insights: {
      version: 1,
      summary: "s",
      strengths: [],
      logic: "l",
      conflicts: [],
      filesAnalysed: files,
      filesSkipped: [
        ...Array.from({ length: options.skipped ?? 0 }, (_, i) => ({ path: `data${i}.csv`, reason: "dataset skipped" })),
        ...Array.from({ length: options.truncated ?? 0 }, (_, i) => ({ path: `big${i}.py`, reason: "Only the first 60,000 characters were sent to the analyzer." })),
      ],
      analyser: "t",
      analysedAt: NOW,
      droppedFindings: 0,
    },
    findings: options.findings ?? [],
    questions: [],
    audit: [],
    createdAt: NOW,
    updatedAt: NOW,
    rev: 0,
  };
}

const ids = (p: ReturnType<typeof planCouncil>) => p.seats.map((s) => s.id);

describe("council sizing", () => {
  it("takes the fast track for one small, clean file", () => {
    const plan = planCouncil(project(), "seed");
    expect(plan.tier).toBe("fast");
    expect(plan.reason).toMatch(/not needed/i);
    // If someone convenes it anyway, the standing four sit.
    expect(ids(plan).sort()).toEqual(["caio", "legal", "privacy", "qa"]);
  });

  it("does not fast-track a regulated area, even for one small file", () => {
    const plan = planCouncil(project({ description: "Predicts repayment to set credit limits." }), "seed");
    expect(plan.tier).toBe("standard");
    expect(plan.seats.find((s) => s.id === "sector")!.why).toMatch(/credit/);
  });

  it("does not fast-track medium findings, scanner findings or personal-data flags", () => {
    expect(planCouncil(project({ findings: [finding({ title: "x", severity: "medium" })] }), "s").tier).not.toBe("fast");
    expect(planCouncil(project({ findings: [finding({ title: "Personal data in files", category: "privacy", source: "scanner" })] }), "s").tier).not.toBe("fast");
    expect(planCouncil(project({ findings: [finding({ title: "Unfair", category: "ethics" })] }), "s").tier).not.toBe("fast");
    // A low-severity note on its own is fine.
    expect(planCouncil(project({ findings: [finding({ title: "No README", category: "value" })] }), "s").tier).toBe("fast");
  });

  it("uses a standard council for a few files, called by what the project needs", () => {
    const plan = planCouncil(
      project({
        files: ["a.py", "b.py", "c.py"],
        bytes: 40_000,
        findings: [finding({ title: "Accuracy is reported on the training data only", severity: "medium", category: "validity" })],
      }),
      "s",
    );
    expect(plan.tier).toBe("standard");
    expect(ids(plan)).toEqual(expect.arrayContaining(["caio", "legal", "privacy", "qa", "validator"]));
    expect(ids(plan)).not.toContain("advisor");
    expect(plan.seats.find((s) => s.id === "validator")!.why).toMatch(/Accuracy is reported/);
  });

  it("convenes the full council for a large zip, and shows why", () => {
    const files = Array.from({ length: 14 }, (_, i) => `src/m${i}.py`);
    const plan = planCouncil(project({ files, bytes: 3 * 1024 * 1024 }), "s");
    expect(plan.tier).toBe("full");
    expect(plan.reason).toMatch(/14 files/);
    expect(plan.reason).toMatch(/3\.0 MB/);
    for (const core of ["caio", "legal", "privacy", "ethics", "domain", "advisor", "qa"] as MemberId[]) expect(ids(plan)).toContain(core);
    // A big build also calls the finance officer.
    expect(ids(plan)).toContain("finance");
  });

  it("goes full for high-severity findings, cut-short files, or a high privacy finding", () => {
    const high = (title: string) => finding({ title, severity: "high", category: "validity" });
    expect(planCouncil(project({ files: ["a.py", "b.py"], findings: [high("one"), high("two")] }), "s").tier).toBe("full");
    expect(planCouncil(project({ files: ["a.py", "b.py"], truncated: 1 }), "s").tier).toBe("full");
    expect(planCouncil(project({ files: ["a.py", "b.py"], findings: [finding({ title: "Password exposed", severity: "high", category: "privacy", source: "scanner" })] }), "s").tier).toBe("full");
    expect(planCouncil(project({ files: ["a.py", "b.py"], findings: [high("one")] }), "s").tier).toBe("standard");
  });

  it("calls the matching specialists", () => {
    const plan = planCouncil(
      project({
        files: ["a.py", "requirements.txt", "b.py"],
        description: "Saves the bank ₹2 crore a year. The model serves live traffic through an API.",
        findings: [
          finding({ title: "Loads or evaluates content in an unsafe way", severity: "medium", category: "privacy" }),
          finding({ title: "No monitoring or switch-off plan is described", category: "feasibility" }),
        ],
      }),
      "s",
    );
    expect(ids(plan)).toEqual(expect.arrayContaining(["security", "mlops", "sector", "finance", "oss_ip"]));
  });

  it("never seats more than the room holds, dropping the lowest-priority specialists", () => {
    const files = Array.from({ length: 20 }, (_, i) => `notebooks/n${i}.ipynb`).concat("requirements.txt");
    const plan = planCouncil(
      project({
        files,
        bytes: 5 * 1024 * 1024,
        description: "Credit scoring that saves the bank money, served live through an API. Reported accuracy 91%.",
        findings: [
          finding({ title: "Password exposed in config.py", severity: "high", category: "privacy", source: "scanner" }),
          finding({ title: "Accuracy is reported on the training data only", severity: "high", category: "validity" }),
          finding({ title: "No monitoring or switch-off plan is described", category: "feasibility" }),
          finding({ title: "Training data has duplicate rows", category: "validity" }),
          finding({ title: "Uses a GPL licence file", category: "quality" }),
        ],
      }),
      "s",
    );
    expect(plan.seats.length).toBeLessThanOrEqual(MAX_SEATS);
    expect(plan.seats).toHaveLength(MAX_SEATS);
    expect(plan.dropped.length).toBeGreaterThan(0);
    expect(ids(plan)).toContain("security");
    expect(plan.dropped).not.toContain("security");
  });

  it("shuffles the seating by seed, but the same seed gives the same room", () => {
    const files = Array.from({ length: 14 }, (_, i) => `m${i}.py`);
    const a = ids(planCouncil(project({ files }), "one"));
    expect(ids(planCouncil(project({ files }), "one"))).toEqual(a);
    const others = ["two", "three", "four", "five"].map((s) => ids(planCouncil(project({ files }), s)));
    expect(others.some((o) => o.join() !== a.join())).toBe(true);
    expect([...a].sort()).toEqual([...others[0]!].sort());
    expect(shuffle([1, 2, 3, 4, 5], "x")).toHaveLength(5);
  });

  it("keeps the fast-track threshold in one place", () => {
    expect(planCouncil(project({ bytes: SIZING.fastMaxBytes }), "s").tier).toBe("fast");
    expect(planCouncil(project({ bytes: SIZING.fastMaxBytes + 1 }), "s").tier).toBe("standard");
  });
});
