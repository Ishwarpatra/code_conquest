/** Domain types for the codeconquest AI project audit platform. */

export type Role = "team" | "reviewer" | "admin";

export interface UserProfile {
  id: string;
  name: string;
  role: Role;
  /** Job title shown to others, e.g. "Data Privacy and Security Officer". */
  title: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Project lifecycle:
 * awaiting_upload → analysing → insights → questions → judging → (rejected | judge_approved)
 * judge_approved → scored (fast track) | council_discuss → council_questions → council_debate → scored
 * `judging`, `council_discuss` and `council_debate` are worked on in the background by an AI step.
 */
export type ProjectStatus =
  | "awaiting_upload"
  | "analysing"
  | "insights"
  | "questions"
  | "judging"
  | "rejected"
  | "judge_approved"
  | "council_discuss"
  | "council_questions"
  | "council_debate"
  | "awaiting_human"
  | "scored"
  | "attention";

/** Statuses where an AI step runs in the background. */
export const AI_WORKING: readonly ProjectStatus[] = ["judging", "council_discuss", "council_debate"];

export type Severity = "high" | "medium" | "low";
export type FindingCategory = "feasibility" | "value" | "validity" | "privacy" | "ethics" | "quality";
export const FINDING_CATEGORIES: readonly FindingCategory[] = ["feasibility", "value", "validity", "privacy", "ethics", "quality"];
export const SEVERITIES: readonly Severity[] = ["high", "medium", "low"];

export interface Evidence {
  file: string;
  location?: string;
  excerpt?: string;
}

/** A short, AI-written way to fix one finding. It is only shown; it is never applied or run. */
export interface FixSuggestion {
  status: "working" | "done" | "failed";
  explanation?: string;
  before?: string;
  after?: string;
  message?: string;
  at: string;
}

export interface Finding {
  id: string;
  version: number;
  title: string;
  severity: Severity;
  category: FindingCategory;
  evidence: Evidence;
  fix: string;
  /** ai = model output, scanner = deterministic secret/PII scan, reviewer = added by a person. */
  source: "ai" | "scanner" | "reviewer";
  status: "open" | "dismissed";
  addedBy?: string;
  dismissedBy?: string;
  dismissReason?: string;
  suggestion?: FixSuggestion;
}

export type QuestionCategory = "feasibility" | "value" | "validity" | "alternatives" | "conflict";

export interface JudgeQuestion {
  id: string;
  version: number;
  category: QuestionCategory;
  question: string;
  answer?: string;
  answeredAt?: string;
}

export interface Conflict {
  claim: string;
  observed: string;
  evidence: string;
}

export interface Insights {
  version: number;
  summary: string;
  strengths: string[];
  logic: string;
  conflicts: Conflict[];
  filesAnalysed: string[];
  filesSkipped: { path: string; reason: string }[];
  analyser: string;
  analysedAt: string;
  /** Model findings dropped because they failed validation (e.g. cited a file that was not uploaded). */
  droppedFindings: number;
}

export const CRITERIA = [
  { id: "feasibility", label: "Feasibility", weight: 25 },
  { id: "value", label: "Value", weight: 25 },
  { id: "validity", label: "Real-world validity", weight: 20 },
  { id: "privacy", label: "Privacy and security", weight: 15 },
  { id: "ethics", label: "Ethics and compliance", weight: 15 },
] as const;
export type CriterionId = (typeof CRITERIA)[number]["id"];
export type Ratings = Record<CriterionId, number>;

export type Band = "approved" | "conditional" | "not_approved";

export interface ScoreResult {
  version: number;
  total: number;
  band: Band;
  breakdown: { criterion: CriterionId; label: string; weight: number; rating: number; points: number }[];
  /** Number of AI raters averaged: council members, or 1 for a fast-track judge score. */
  reviewers: number;
  scoredAt: string;
}

/** The AI Judge's decision after the team answered its questions. */
export interface JudgeVerdict {
  version: number;
  decision: "approve" | "reject";
  summary: string;
  reasons: string[];
  /** Used as the score when the council is skipped on the fast track. */
  ratings: Ratings;
  analyser: string;
  decidedAt: string;
}

/* ------------------------------ AI Council ------------------------------ */

export type MemberId =
  | "caio"
  | "legal"
  | "privacy"
  | "ethics"
  | "domain"
  | "advisor"
  | "qa"
  | "security"
  | "validator"
  | "data_quality"
  | "finance"
  | "oss_ip"
  | "mlops"
  | "sector";

/** fast = no council needed by default; standard = a small panel; full = a large panel. */
export type CouncilTier = "fast" | "standard" | "full";
export type Vote = "approve" | "conditional" | "against";

export interface CouncilSeat {
  id: MemberId;
  /** Why this officer was called, shown next to the seat. */
  why: string;
}

export interface CouncilPlan {
  tier: CouncilTier;
  reason: string;
  /** In seating order (shuffled once, when the plan is made). */
  seats: CouncilSeat[];
  /** Specialists that were triggered but did not fit in the room. */
  dropped: MemberId[];
}

export interface CouncilStatement {
  member: MemberId;
  text: string;
  concerns: string[];
}

export interface CouncilQuestion {
  id: string;
  member: MemberId;
  question: string;
  answer?: string;
  answeredAt?: string;
}

export interface DebateTurn {
  member: MemberId;
  to?: MemberId;
  text: string;
}

export interface CouncilStance {
  member: MemberId;
  vote: Vote;
  reasoning: string;
  ratings: Ratings;
}

export interface Council {
  version: number;
  plan: CouncilPlan;
  /** 0 = not convened, 1 = initial discussion, 2 = questions for the team, 3 = debate and consensus. */
  phase: 0 | 1 | 2 | 3;
  statements: CouncilStatement[];
  questions: CouncilQuestion[];
  debate: DebateTurn[];
  stances: CouncilStance[];
  /** Fixable issues the council attaches to its score. */
  conditions: string[];
  summary: string;
  analyser?: string;
  completedAt?: string;
}

export interface AuditEvent {
  at: string;
  actorId: string;
  actorName: string;
  action: string;
  detail: string;
}

export interface UploadedFile {
  key: string;
  name: string;
  size: number;
  /** SHA-256 of the uploaded bytes, recorded by the pipeline so a shared evidence page can be checked against the real file. */
  sha256?: string;
}

/** An opt-in public evidence link. Valid only for the version that was signed off. */
export interface HumanDecision {
  decision: "accepted" | "rejected";
  reviewerId: string;
  reviewerName: string;
  reviewerTitle: string;
  comment: string;
  version: number;
  at: string;
}

export interface Share {
  /** `<projectId>.<secret>`; the secret is the unguessable part. */
  token: string;
  version: number;
  sharedAt: string;
}

export interface Project {
  id: string;
  name: string;
  /** The team's own description: the claims the AI Judge checks against the code. */
  description: string;
  ownerId: string;
  ownerName: string;
  version: number;
  status: ProjectStatus;
  progress: number;
  progressLabel: string;
  /** Key the next upload must use; anything else is ignored by the pipeline. */
  pendingUploadKey?: string;
  file?: UploadedFile;
  insights?: Insights;
  findings: Finding[];
  questions: JudgeQuestion[];
  verdict?: JudgeVerdict;
  council?: Council;
  score?: ScoreResult;
  /** Present only while the student has switched on their public evidence page. */
  share?: Share;
  /**
   * Whether a human reviewer must accept the AI result before it is final.
   * Chosen by the team when the project is created. Missing means yes.
   */
  humanReview?: boolean;
  /** The human reviewer's decision on the current version, once made. */
  humanDecision?: HumanDecision;
  /** Set when a background AI step failed; the owner can retry it. */
  aiError?: string;
  failure?: string;
  audit: AuditEvent[];
  createdAt: string;
  updatedAt: string;
  /** Optimistic-locking revision. */
  rev: number;
}

/** A background AI step, run by the pipeline Lambda (or in-process locally). */
export type AiTask =
  | { task: "verdict"; projectId: string; version: number }
  | { task: "council_discuss"; projectId: string; version: number }
  | { task: "council_debate"; projectId: string; version: number }
  | { task: "suggest_fix"; projectId: string; version: number; findingId: string };

/** Limits that keep project items well under DynamoDB's 400 KB item size. */
export const LIMITS = {
  nameMax: 120,
  descriptionMax: 4000,
  answerMax: 2000,
  findingsMax: 80,
  auditMax: 300,
  suggestionsMax: 12,
  councilQuestionsMax: 5,
} as const;
