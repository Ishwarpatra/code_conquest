/** Mirrors the backend's src/audit/model.ts (see docs/frontend-contract.md). */

export type Role = "team" | "reviewer" | "admin";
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
export type Severity = "high" | "medium" | "low";
export type FindingCategory = "feasibility" | "value" | "validity" | "privacy" | "ethics" | "quality";
export type CriterionId = "feasibility" | "value" | "validity" | "privacy" | "ethics";
export type Ratings = Record<CriterionId, number>;
export type Band = "approved" | "conditional" | "not_approved";

export interface UserProfile {
  id: string;
  name: string;
  role: Role;
  title: string;
}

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
  evidence: { file: string; location?: string; excerpt?: string };
  fix: string;
  source: "ai" | "scanner" | "reviewer";
  status: "open" | "dismissed";
  addedBy?: string;
  dismissedBy?: string;
  dismissReason?: string;
  suggestion?: FixSuggestion;
}

export interface JudgeQuestion {
  id: string;
  version: number;
  category: "feasibility" | "value" | "validity" | "alternatives" | "conflict";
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

export interface ScoreResult {
  version: number;
  total: number;
  band: Band;
  breakdown: { criterion: CriterionId; label: string; weight: number; rating: number; points: number }[];
  reviewers: number;
  scoredAt: string;
}

export interface JudgeVerdict {
  version: number;
  decision: "approve" | "reject";
  summary: string;
  reasons: string[];
  ratings: Ratings;
  analyser: string;
  decidedAt: string;
}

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
export type CouncilTier = "fast" | "standard" | "full";
export type Vote = "approve" | "conditional" | "against";

export interface CouncilSeat {
  id: MemberId;
  why: string;
}

export interface CouncilPlan {
  tier: CouncilTier;
  reason: string;
  seats: CouncilSeat[];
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
  phase: 0 | 1 | 2 | 3;
  statements: CouncilStatement[];
  questions: CouncilQuestion[];
  debate: DebateTurn[];
  stances: CouncilStance[];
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
  insights?: Insights;
  findings: Finding[];
  questions: JudgeQuestion[];
  verdict?: JudgeVerdict;
  council?: Council;
  score?: ScoreResult;
  /** Present while the student's public evidence page is switched on. `token` is the secret in the link. */
  share?: { token: string; version: number; sharedAt: string };
  aiError?: string;
  /** Whether a human reviewer must accept the AI result. Missing means yes. */
  humanReview?: boolean;
  humanDecision?: HumanDecision;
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

export interface PlatformConfig {
  authMode: "demo" | "cognito";
  maxUploadBytes: number;
  criteria: Criterion[];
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
  verdict: JudgeVerdict | null;
  council: Council | null;
  audit: AuditEvent[];
  generatedAt: string;
}

/** A human reviewer's decision on the AI result, when the team asked for one. */
export interface HumanDecision {
  decision: "accepted" | "rejected";
  reviewerId: string;
  reviewerName: string;
  reviewerTitle: string;
  comment: string;
  version: number;
  at: string;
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
  signoffs: { stage: number; stageTitle: string; reviewerName: string; reviewerTitle: string; decision: string; at: string }[];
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

export interface FindingInput {
  title: string;
  severity: Severity;
  category: FindingCategory;
  file?: string;
  fix?: string;
}
