/** Domain types for the codeconquest AI project audit platform. */

export type Role = "team" | "reviewer" | "admin";
export type Stage = 1 | 2 | 3;
export const STAGES: readonly Stage[] = [1, 2, 3];

export interface UserProfile {
  id: string;
  name: string;
  role: Role;
  /** Job title shown to others, e.g. "Data Privacy and Security Officer". */
  title: string;
  /** Stages this reviewer is assigned to by default on new projects. */
  stages: Stage[];
  createdAt: string;
  updatedAt: string;
}

export type ProjectStatus =
  | "awaiting_upload"
  | "analysing"
  | "questions"
  | "stage1"
  | "fixes_needed"
  | "stage2"
  | "rejected"
  | "stage3"
  | "scored"
  | "attention";

export type Severity = "high" | "medium" | "low";
export type FindingCategory = "feasibility" | "value" | "validity" | "privacy" | "ethics" | "quality";
export const FINDING_CATEGORIES: readonly FindingCategory[] = ["feasibility", "value", "validity", "privacy", "ethics", "quality"];
export const SEVERITIES: readonly Severity[] = ["high", "medium", "low"];

export interface Evidence {
  file: string;
  location?: string;
  excerpt?: string;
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
}

export type QuestionCategory = "feasibility" | "value" | "validity" | "conflict";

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

export type Decision = "pass" | "fixes" | "accept" | "reject" | "score";

export const CRITERIA = [
  { id: "feasibility", label: "Feasibility", weight: 25 },
  { id: "value", label: "Value", weight: 25 },
  { id: "validity", label: "Real-world validity", weight: 20 },
  { id: "privacy", label: "Privacy and security", weight: 15 },
  { id: "ethics", label: "Ethics and compliance", weight: 15 },
] as const;
export type CriterionId = (typeof CRITERIA)[number]["id"];
export type Ratings = Record<CriterionId, number>;

export interface Review {
  id: string;
  version: number;
  stage: Stage;
  reviewerId: string;
  reviewerName: string;
  reviewerTitle: string;
  decision: Decision;
  comment: string;
  fixes: string[];
  checklist: Record<string, boolean>;
  ratings?: Ratings;
  createdAt: string;
}

export type Band = "approved" | "conditional" | "not_approved";

export interface ScoreResult {
  version: number;
  total: number;
  band: Band;
  breakdown: { criterion: CriterionId; label: string; weight: number; rating: number; points: number }[];
  reviewers: number;
  scoredAt: string;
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
  assignments: Record<"1" | "2" | "3", string[]>;
  insights?: Insights;
  findings: Finding[];
  questions: JudgeQuestion[];
  reviews: Review[];
  score?: ScoreResult;
  /** Present only while the student has switched on their public evidence page. */
  share?: Share;
  failure?: string;
  audit: AuditEvent[];
  createdAt: string;
  updatedAt: string;
  /** Optimistic-locking revision. */
  rev: number;
}

export const STAGE_INFO: Record<Stage, { title: string; outcome: string; checklist: { id: string; label: string }[] }> = {
  1: {
    title: "Fix",
    outcome: "List of fixes, or pass to Stage 2",
    checklist: [
      { id: "code_matches", label: "Does the code match the description?" },
      { id: "personal_data", label: "Is personal data protected?" },
      { id: "secrets", label: "Are secrets kept out of the code?" },
      { id: "business_need", label: "Is the business need clear?" },
    ],
  },
  2: {
    title: "Decide",
    outcome: "Accept, or reject with a short description",
    checklist: [
      { id: "lawful", label: "Is the data use lawful and consented?" },
      { id: "fairness", label: "Is unfair treatment of groups ruled out?" },
      { id: "harm", label: "Is the harm from a wrong answer acceptable?" },
    ],
  },
  3: {
    title: "Full review",
    outcome: "Approval score out of 100",
    checklist: [
      { id: "resolved", label: "Are earlier issues resolved?" },
      { id: "worth_risk", label: "Is the value worth the risk?" },
      { id: "monitoring", label: "Can it be monitored and switched off?" },
    ],
  },
};

/** Limits that keep project items well under DynamoDB's 400 KB item size. */
export const LIMITS = {
  nameMax: 120,
  descriptionMax: 4000,
  commentMax: 2000,
  answerMax: 2000,
  fixesMax: 20,
  findingsMax: 80,
  auditMax: 300,
  reviewsMax: 200,
} as const;
