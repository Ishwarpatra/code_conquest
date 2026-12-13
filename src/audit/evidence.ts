import { timingSafeEqual } from "node:crypto";
import type { Band, FindingCategory, Project, Severity } from "./model";
import { maskSensitive } from "./scan";

/**
 * The public, read-only "evidence page" for a project a mentor has signed off.
 *
 * This is the only place a project becomes visible without signing in, so it
 * is an allow-list: each field below is copied on purpose. It never includes
 * source code, evidence excerpts, reviewer comments, the team's answers, the
 * audit log or storage keys. Free text is run through the same masking rules
 * as the secret and personal-data scan.
 */

export interface PublicEvidence {
  project: {
    name: string;
    studentName: string;
    /** What the student said the project does: the claims that were checked. */
    claims: string;
    version: number;
    fileName: string | null;
    fileSize: number | null;
    /** SHA-256 of the reviewed upload. Re-hash the file you were given and compare. */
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

const NOTICE =
  "The AI found and questioned; people decided. Each finding was reviewable and could be overridden by a mentor. This page shows the result, not the source code.";

/** Splits `<projectId>.<secret>`; ids are UUIDs, so the first dot is the separator. */
export function parseShareToken(token: string): { projectId: string; secret: string } | null {
  const dot = token.indexOf(".");
  if (dot < 1 || dot === token.length - 1 || token.length > 200) return null;
  return { projectId: token.slice(0, dot), secret: token.slice(dot + 1) };
}

export function tokenMatches(stored: string, given: string): boolean {
  const a = Buffer.from(stored);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Returns null when the link is revoked, stale (a newer version exists) or the project is no longer signed off. */
export function buildEvidence(p: Project): PublicEvidence | null {
  const share = p.share;
  if (!share || p.status !== "scored" || !p.score) return null;
  if (share.version !== p.version || p.score.version !== p.version) return null;

  const mask = maskSensitive;
  const signoffs: PublicEvidence["signoffs"] = [];
  const judged = [...p.audit].reverse().find((e) => e.action === "verdict");
  if (p.verdict) signoffs.push({ stage: 1, stageTitle: "AI Judge", reviewerName: "AI Judge", reviewerTitle: p.insights?.analyser ?? "", decision: "approved", at: judged?.at ?? p.score.scoredAt });
  if (p.council?.completedAt) {
    signoffs.push({ stage: 2, stageTitle: "AI Council", reviewerName: "AI Council", reviewerTitle: `${p.council.plan.seats.length} members`, decision: "scored", at: p.council.completedAt });
  }
  const human = p.humanDecision;
  if (human && human.version === p.version && human.decision === "accepted") {
    signoffs.push({ stage: 3, stageTitle: "Human review", reviewerName: mask(human.reviewerName), reviewerTitle: mask(human.reviewerTitle), decision: "accepted", at: human.at });
  }
  const findings = p.findings.filter((f) => f.version === p.version);
  const questions = p.questions.filter((q) => q.version === p.version);

  return {
    project: {
      name: mask(p.name),
      studentName: mask(p.ownerName),
      claims: mask(p.description),
      version: p.version,
      fileName: p.file ? mask(p.file.name) : null,
      fileSize: p.file?.size ?? null,
      fileSha256: p.file?.sha256 ?? null,
    },
    score: {
      total: p.score.total,
      band: p.score.band,
      reviewers: p.score.reviewers,
      scoredAt: p.score.scoredAt,
      breakdown: p.score.breakdown.map((b) => ({ label: b.label, weight: b.weight, rating: b.rating, points: b.points })),
    },
    signoffs,
    ai: {
      analyser: p.insights?.analyser ?? "unknown",
      summary: mask(p.insights?.summary ?? ""),
      strengths: (p.insights?.strengths ?? []).map(mask),
      conflictsFound: p.insights?.conflicts.length ?? 0,
      questionsAnswered: questions.filter((q) => !!q.answer).length,
      questionsTotal: questions.length,
      findings: findings.map((f) => ({
        title: mask(f.title),
        severity: f.severity,
        category: f.category,
        status: f.status,
        source: f.source,
      })),
    },
    sharedAt: share.sharedAt,
    notice: NOTICE,
  };
}
