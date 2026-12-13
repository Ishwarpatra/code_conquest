import type { Band, FindingCategory, ProjectStatus, Role, Severity } from "./api/types";
import type { Tab } from "./router";

export const STATUS: Record<ProjectStatus, { label: string; tone: "neutral" | "busy" | "action" | "good" | "warn" | "bad" }> = {
  awaiting_upload: { label: "Waiting for upload", tone: "neutral" },
  analysing: { label: "Analysing", tone: "busy" },
  insights: { label: "AI Insights ready", tone: "action" },
  questions: { label: "AI Judge questions", tone: "action" },
  judging: { label: "AI Judge deciding", tone: "busy" },
  rejected: { label: "Rejected by AI Judge", tone: "bad" },
  judge_approved: { label: "Approved by AI Judge", tone: "action" },
  council_discuss: { label: "Council discussing", tone: "busy" },
  council_questions: { label: "Council questions", tone: "action" },
  council_debate: { label: "Council debating", tone: "busy" },
  awaiting_human: { label: "Waiting for human review", tone: "action" },
  scored: { label: "Scored", tone: "good" },
  attention: { label: "Needs attention", tone: "bad" },
};

export const BAND: Record<Band, { label: string; tone: "good" | "warn" | "bad" }> = {
  approved: { label: "Approved", tone: "good" },
  conditional: { label: "Conditional", tone: "warn" },
  not_approved: { label: "Not approved", tone: "bad" },
};

export const ROLE: Record<Role, string> = { team: "Student", reviewer: "Mentor", admin: "Admin" };

export const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

export const CATEGORY: Record<FindingCategory, string> = {
  feasibility: "Feasibility",
  value: "Value",
  validity: "Real-world validity",
  privacy: "Privacy and security",
  ethics: "Ethics and compliance",
  quality: "Quality",
};

/** Ordered milestones for the progress tracker. */
export const MILESTONES = [
  { id: "upload", label: "Upload" },
  { id: "insights", label: "AI Insights" },
  { id: "judge", label: "AI Judge" },
  { id: "council", label: "AI Council" },
  { id: "score", label: "Score" },
] as const;

/** Index of the milestone the project is currently at. */
export function milestoneIndex(status: ProjectStatus): number {
  switch (status) {
    case "awaiting_upload":
    case "attention":
      return 0;
    case "analysing":
    case "insights":
      return 1;
    case "questions":
    case "judging":
    case "rejected":
      return 2;
    case "judge_approved":
    case "council_discuss":
    case "council_questions":
    case "council_debate":
      return 3;
    case "awaiting_human":
    case "scored":
      return 4;
  }
}

/** The tab a project is most useful on right now. */
export function tabForStatus(status: ProjectStatus): Tab {
  switch (status) {
    case "questions":
    case "judging":
    case "rejected":
    case "judge_approved":
      return "judge";
    case "council_discuss":
    case "council_questions":
    case "council_debate":
      return "council";
    case "awaiting_human":
      return "judge";
    case "scored":
      return "report";
    default:
      return "insights";
  }
}

/** Statuses where an AI step is working in the background and the page should keep polling. */
export function aiWorking(status: ProjectStatus): boolean {
  return status === "judging" || status === "council_discuss" || status === "council_debate";
}
