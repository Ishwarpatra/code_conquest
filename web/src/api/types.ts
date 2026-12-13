/** Mirrors the backend's src/audit/model.ts (see docs/frontend-contract.md). */

export type Role = "team" | "reviewer" | "admin";
export type Stage = 1 | 2 | 3;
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
export type CriterionId = "feasibility" | "value" | "validity" | "privacy" | "ethics";
export type Ratings = Record<CriterionId, number>;
export type Band = "approved" | "conditional" | "not_approved";
export type Decision = "pass" | "fixes" | "accept" | "reject" | "score";

export interface UserProfile {
  id: string;
  name: string;
  role: Role;
  title: string;
  stages: Stage[];
}

export interface Finding {
  id: string;
  version: number;
  title: string;
  severity: Severity;
  category: FindingCategory;
  evidence: { file: string; location?: string; excerpt?: string };
  fix: string;
  source: "ai" | "scanner" | "reviewer";
  status: "open" | "dismissed";
  addedBy?: string;
  dismissedBy?: string;
  dismissReason?: string;
}

export interface JudgeQuestion {
  id: string;
  version: number;
  category: "feasibility" | "value" | "validity" | "conflict";
  question: string;
  answer?: string;
  answeredAt?: string;
}

export interface Insights {
  version: number;
  summary: string;
  strengths: string[];
  logic: string;
  conflicts: { claim: string; observed: string; evidence: string }[];
  filesAnalysed: string[];
  filesSkipped: { path: string; reason: string }[];
  analyser: string;
  analysedAt: string;
  droppedFindings: number;
}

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

export interface Project {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  ownerName: string;
  version: number;
  status: ProjectStatus;
  progress: number;
  progressLabel: string;
  file?: { key: string; name: string; size: number; sha256?: string };
  assignments: Record<"1" | "2" | "3", string[]>;
  insights?: Insights;
  findings: Finding[];
  questions: JudgeQuestion[];
  reviews: Review[];
  score?: ScoreResult;
  /** Present while the student's public evidence page is switched on. `token` is the secret in the link. */
  share?: { token: string; version: number; sharedAt: string };
  failure?: string;
  audit: AuditEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  ownerId: string;
  ownerName: string;
  version: number;
  status: ProjectStatus;
  progress: number;
  progressLabel: string;
  openFindings: number;
  highFindings: number;
  score: { total: number; band: Band } | null;
  awaitingMe: boolean;
  updatedAt: string;
  createdAt: string;
}

export interface Criterion {
  id: CriterionId;
  label: string;
  weight: number;
}

export interface StageInfo {
  title: string;
  outcome: string;
  checklist: { id: string; label: string }[];
}

export interface PlatformConfig {
  authMode: "demo" | "cognito";
  maxUploadBytes: number;
  criteria: Criterion[];
  stages: Record<"1" | "2" | "3", StageInfo>;
  demoUsers: UserProfile[];
}

export interface UploadTicket {
  url: string;
  fields: Record<string, string>;
  maxBytes: number;
  expiresAt: string;
}

export interface Report {
  project: Pick<Project, "id" | "name" | "description" | "ownerName" | "version" | "status"> & { file: Project["file"] | null };
  score: ScoreResult | null;
  criteria: Criterion[];
  insights: Insights | null;
  findings: Finding[];
  questions: JudgeQuestion[];
  decisions: Review[];
  audit: AuditEvent[];
  generatedAt: string;
}

/** What anyone with the link sees. Mirrors src/audit/evidence.ts; contains no source code, comments or answers. */
export interface PublicEvidence {
  project: {
    name: string;
    studentName: string;
    claims: string;
    version: number;
    fileName: string | null;
    fileSize: number | null;
    fileSha256: string | null;
  };
  score: {
    total: number;
    band: Band;
    reviewers: number;
    scoredAt: string;
    breakdown: { label: string; weight: number; rating: number; points: number }[];
  };
  signoffs: { stage: Stage; stageTitle: string; reviewerName: string; reviewerTitle: string; decision: string; at: string }[];
  ai: {
    analyser: string;
    summary: string;
    strengths: string[];
    conflictsFound: number;
    questionsAnswered: number;
    questionsTotal: number;
    findings: { title: string; severity: Severity; category: FindingCategory; status: "open" | "dismissed"; source: "ai" | "scanner" | "reviewer" }[];
  };
  sharedAt: string;
  notice: string;
}

export interface ReviewInput {
  stage: Stage;
  decision: Decision;
  comment?: string;
  fixes?: string[];
  checklist?: Record<string, boolean>;
  ratings?: Ratings;
}

export interface FindingInput {
  title: string;
  severity: Severity;
  category: FindingCategory;
  file?: string;
  fix?: string;
}
