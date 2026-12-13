import type { CouncilPlan, CouncilSeat, CouncilTier, CriterionId, Finding, FindingCategory, MemberId, Project } from "./model";

/**
 * The AI Council: who exists, and who is called for a given project.
 * Sizing is rule-based (not a model decision) so it is explainable: every seat
 * carries the reason it was called, and the thresholds are in one place.
 */

export interface Member {
  id: MemberId;
  title: string;
  /** What this officer looks at; used in prompts and by the heuristic analyser. */
  focus: string;
  core: boolean;
  /** Finding categories this officer cares most about. */
  categories: FindingCategory[];
  /** Score criteria this officer is most sensitive to. */
  criteria: CriterionId[];
}

export const ROSTER: Record<MemberId, Member> = {
  caio: { id: "caio", title: "Chief AI Officer", focus: "overall AI strategy, ownership after launch, fit with company AI policy", core: true, categories: ["feasibility", "value"], criteria: ["feasibility", "value"] },
  legal: { id: "legal", title: "Legal and Compliance Counsel", focus: "lawful basis, consent, contracts, regulatory exposure", core: true, categories: ["privacy", "ethics"], criteria: ["ethics", "privacy"] },
  privacy: { id: "privacy", title: "Data Privacy and Security Officer", focus: "personal data, retention, access, secrets, security of the code", core: true, categories: ["privacy"], criteria: ["privacy"] },
  ethics: { id: "ethics", title: "Ethics and Risk Officer", focus: "fairness between groups, harm from wrong answers, appeal routes", core: true, categories: ["ethics", "validity"], criteria: ["ethics", "validity"] },
  domain: { id: "domain", title: "Domain and Business Unit Owner", focus: "business need, who uses the output, expected benefit", core: true, categories: ["value", "feasibility"], criteria: ["value", "feasibility"] },
  advisor: { id: "advisor", title: "External Advisory Officer", focus: "independent view, alternatives, market and reputation risk", core: true, categories: ["value", "validity"], criteria: ["value", "validity"] },
  qa: { id: "qa", title: "Quality Assurance Officer", focus: "tests, documentation, code cleanliness, reproducibility", core: true, categories: ["quality", "validity"], criteria: ["validity", "feasibility"] },
  security: { id: "security", title: "Security Architect", focus: "secrets, unsafe loading or execution, supply-chain and access risks", core: false, categories: ["privacy", "quality"], criteria: ["privacy"] },
  validator: { id: "validator", title: "ML Model Validator", focus: "evaluation method, held-out data, leakage and claimed accuracy", core: false, categories: ["validity"], criteria: ["validity"] },
  data_quality: { id: "data_quality", title: "Data Quality Engineer", focus: "data sources, cleaning, splits, refresh and lineage", core: false, categories: ["validity", "quality"], criteria: ["validity", "feasibility"] },
  finance: { id: "finance", title: "Finance and ROI Officer", focus: "cost to build and run versus the claimed benefit", core: false, categories: ["value"], criteria: ["value"] },
  oss_ip: { id: "oss_ip", title: "Open-source and IP Officer", focus: "third-party licences, dataset rights, copyright", core: false, categories: ["ethics", "quality"], criteria: ["ethics"] },
  mlops: { id: "mlops", title: "MLOps and Reliability Officer", focus: "monitoring, drift, alerts, rollback and switch-off", core: false, categories: ["feasibility", "quality"], criteria: ["feasibility"] },
  sector: { id: "sector", title: "Sector Regulator Liaison", focus: "sector rules for credit, hiring, health or insurance", core: false, categories: ["ethics", "privacy"], criteria: ["ethics", "privacy"] },
};

export const CORE_ORDER: MemberId[] = ["caio", "legal", "privacy", "ethics", "domain", "advisor", "qa"];
/** Highest priority first: this is the order specialists are dropped from the bottom when the room is full. */
export const SPECIALIST_ORDER: MemberId[] = ["security", "validator", "sector", "mlops", "data_quality", "finance", "oss_ip"];
/** Standing members of a standard (or convened fast-track) council. */
export const STANDING: MemberId[] = ["caio", "legal", "privacy", "qa"];

export const MAX_SEATS = 12;

/** Tuning knobs for the sizing rules. */
export const SIZING = {
  fastMaxBytes: 20 * 1024,
  fullFiles: 12,
  fullBytes: 2 * 1024 * 1024,
  fullHighFindings: 2,
  fullSkippedFiles: 5,
} as const;

const SECTOR_WORDS = /\b(credit|loan|lending|insur\w*|hiring|recruit\w*|resume|cv|health\w*|patient|medical|bank\w*|kyc|payroll|admission|tenant)\b/i;
const FINANCE_WORDS = /\b(save|saving|savings|cost|revenue|roi|profit|budget|crore|lakh)\b|[₹$]/i;
const SERVING_WORDS = /\b(serve|serving|endpoint|real-?time|production|deployed?|live|api)\b/i;
const MANIFEST = /(^|\/)(requirements[^/]*\.txt|pyproject\.toml|package\.json|environment\.ya?ml|pipfile|poetry\.lock)$/i;
const TRUNCATED = /first 60,000|batch limit/i;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Seeded Fisher–Yates: the same seed always gives the same seating. */
export function shuffle<T>(items: T[], seed: string): T[] {
  const rand = mulberry32(hash(seed));
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const clip = (text: string, n = 90) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);
const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/**
 * Decides how big the council is and who sits on it.
 * `seed` fixes the (random) seating order so a reload shows the same room.
 */
export function planCouncil(p: Project, seed: string): CouncilPlan {
  const open: Finding[] = p.findings.filter((f) => f.version === p.version && f.status === "open");
  const files = p.insights?.filesAnalysed ?? [];
  const notebooks = files.filter((f) => /\.ipynb$/i.test(f)).length;
  const skipped = p.insights?.filesSkipped ?? [];
  const cut = skipped.filter((s) => TRUNCATED.test(s.reason)).length;
  const bytes = p.file?.size ?? 0;
  const high = open.filter((f) => f.severity === "high");
  const medium = open.filter((f) => f.severity === "medium");
  const text = `${p.description} ${p.name}`;
  const find = (test: (f: Finding) => boolean) => open.find(test);
  const byTitle = (re: RegExp) => find((f) => re.test(f.title) || re.test(f.fix));

  /* ----- specialists: each is called only when something in the project asks for it ----- */
  const called = new Map<MemberId, string>();
  const call = (id: MemberId, why: string) => {
    if (!called.has(id)) called.set(id, clip(why));
  };
  const security = find((f) => f.source === "scanner" && f.category === "privacy" && /exposed|private key|unsafe path/i.test(f.title)) ?? byTitle(/pickle|eval|exec|unsafe/i);
  if (security) call("security", `Called: ${security.title}`);
  const validity = find((f) => f.category === "validity");
  if (validity) call("validator", `Called: ${validity.title}`);
  else if (/\b(accuracy|f1|auc|precision|recall)\b[^.]{0,30}\d/i.test(text)) call("validator", "Called: the description claims a measured accuracy");
  const sector = SECTOR_WORDS.exec(text);
  if (sector) call("sector", `Called: regulated area (“${sector[0].toLowerCase()}”)`);
  const ops = byTitle(/monitor|drift|switch-off|alert/i);
  if (ops) call("mlops", `Called: ${ops.title}`);
  else if (SERVING_WORDS.test(text)) call("mlops", "Called: the model serves live traffic");
  const data = byTitle(/dataset|training data|leak|duplicate|missing value|data quality/i);
  if (data) call("data_quality", `Called: ${data.title}`);
  else if (notebooks >= 2 || files.length >= 6) call("data_quality", `Called: ${files.length} files with data work`);
  if (FINANCE_WORDS.test(text)) call("finance", "Called: the description claims a cost or revenue benefit");
  else if (files.length >= SIZING.fullFiles) call("finance", `Called: a large build (${files.length} files)`);
  const licence = byTitle(/licen[cs]e|copyright|open.?source/i);
  if (licence) call("oss_ip", `Called: ${licence.title}`);
  else if (files.some((f) => MANIFEST.test(f)) && files.length >= 3) call("oss_ip", "Called: third-party dependencies are declared");
  else if (files.some((f) => /(^|\/)(vendor|third[_-]?party|licen[cs]e)/i.test(f))) call("oss_ip", "Called: vendored or licensed code");

  /* ----- tier ----- */
  const personalOrEthics = open.some((f) => f.category === "privacy" || f.category === "ethics");
  const scanner = open.some((f) => f.source === "scanner");
  const fast =
    files.length <= 1 && bytes <= SIZING.fastMaxBytes && high.length === 0 && medium.length === 0 && !personalOrEthics && !scanner && !sector;
  const fullReasons: string[] = [];
  if (files.length >= SIZING.fullFiles) fullReasons.push(`${files.length} files`);
  if (bytes >= SIZING.fullBytes) fullReasons.push(`a ${mb(bytes)} upload`);
  if (cut >= 1 || skipped.length >= SIZING.fullSkippedFiles) fullReasons.push(`${Math.max(cut, skipped.length)} file${Math.max(cut, skipped.length) === 1 ? "" : "s"} skipped or cut short`);
  if (high.length >= SIZING.fullHighFindings) fullReasons.push(`${high.length} high-severity findings`);
  const risky = open.find((f) => f.severity === "high" && (f.category === "privacy" || f.category === "ethics"));
  if (risky) fullReasons.push(`a high-severity ${risky.category} finding`);
  const tier: CouncilTier = fullReasons.length ? "full" : fast ? "fast" : "standard";
  const reason =
    tier === "full"
      ? `Full council: ${fullReasons.join(", ")}.`
      : tier === "fast"
        ? `Council not needed by default: ${files.length === 1 ? "one small file" : "a small upload"} (${bytes <= 1024 ? `${bytes} B` : `${Math.round(bytes / 1024)} KB`}), no high or medium findings and no personal-data, ethics or regulated-sector flags.`
        : `Standard council: ${[
            `${files.length} file${files.length === 1 ? "" : "s"}`,
            sector ? `a regulated area (“${sector[0].toLowerCase()}”)` : "",
            medium.length + high.length ? `${medium.length + high.length} medium or high finding${medium.length + high.length === 1 ? "" : "s"}` : "",
          ]
            .filter(Boolean)
            .join(", ")}.`;

  /* ----- seats ----- */
  const why = new Map<MemberId, string>();
  if (tier === "full") {
    for (const id of CORE_ORDER) why.set(id, "Full council: large or high-risk project");
  } else {
    for (const id of STANDING) why.set(id, "Standing member");
    const ethics = find((f) => f.category === "ethics");
    if (ethics) why.set("ethics", clip(`Called: ${ethics.title}`));
    const value = find((f) => f.category === "value" || f.category === "feasibility");
    if (value) why.set("domain", clip(`Called: ${value.title}`));
  }
  for (const id of SPECIALIST_ORDER) if (called.has(id)) why.set(id, called.get(id)!);

  const core = CORE_ORDER.filter((id) => why.has(id));
  const specialists = SPECIALIST_ORDER.filter((id) => why.has(id));
  const room = Math.max(0, MAX_SEATS - core.length);
  const seated = [...core, ...specialists.slice(0, room)];
  const dropped = specialists.slice(room);

  const seats: CouncilSeat[] = shuffle(seated, `${seed}:${p.id}:${p.version}`).map((id) => ({ id, why: why.get(id)! }));
  return { tier, reason, seats, dropped };
}
