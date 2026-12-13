import type { Band, FindingCategory, ProjectStatus, Role, Severity } from "./api/types";

export const STATUS: Record<ProjectStatus, { label: string; tone: "neutral" | "busy" | "action" | "good" | "warn" | "bad" }> = {
  awaiting_upload: { label: "Waiting for upload", tone: "neutral" },
  analysing: { label: "Analysing", tone: "busy" },
  questions: { label: "AI Judge questions", tone: "action" },
  stage1: { label: "Stage 1 · Fix", tone: "action" },
  fixes_needed: { label: "Fixes needed", tone: "warn" },
  stage2: { label: "Stage 2 · Decide", tone: "action" },
  rejected: { label: "Rejected", tone: "bad" },
  stage3: { label: "Stage 3 · Full review", tone: "action" },
  scored: { label: "Scored", tone: "good" },
  attention: { label: "Needs attention", tone: "bad" },
};

export const BAND: Record<Band, { label: string; tone: "good" | "warn" | "bad" }> = {
  approved: { label: "Approved", tone: "good" },
  conditional: { label: "Conditional", tone: "warn" },
  not_approved: { label: "Not approved", tone: "bad" },
};

export const ROLE: Record<Role, string> = { team: "Project team", reviewer: "Reviewer", admin: "Admin" };

export const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

export const CATEGORY: Record<FindingCategory, string> = {
  feasibility: "Feasibility",
  value: "Value",
  validity: "Real-world validity",
  privacy: "Privacy and security",
  ethics: "Ethics and compliance",
  quality: "Quality",
};

/** Ordered milestones for the stage tracker. */
export const MILESTONES = [
  { id: "upload", label: "Upload" },
  { id: "insights", label: "AI Insights" },
  { id: "judge", label: "AI Judge" },
  { id: "stage1", label: "Stage 1 · Fix" },
  { id: "stage2", label: "Stage 2 · Decide" },
  { id: "stage3", label: "Stage 3 · Review" },
  { id: "score", label: "Score" },
] as const;

/** Index of the milestone the project is currently at. */
export function milestoneIndex(status: ProjectStatus): number {
  switch (status) {
    case "awaiting_upload":
    case "attention":
      return 0;
    case "analysing":
      return 1;
    case "questions":
      return 2;
    case "stage1":
    case "fixes_needed":
      return 3;
    case "stage2":
    case "rejected":
      return 4;
    case "stage3":
      return 5;
    case "scored":
      return 6;
  }
}

export function scorePreview(ratings: Record<string, number>, criteria: { id: string; weight: number }[]): number {
  return Math.round(criteria.reduce((sum, c) => sum + ((ratings[c.id] ?? 0) / 10) * c.weight, 0) * 10) / 10;
}
