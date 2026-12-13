import { CRITERIA, type Band, type CriterionId, type Ratings, type ScoreResult } from "./model";

export function isRatings(value: unknown): value is Ratings {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return CRITERIA.every((c) => {
    const r = v[c.id];
    return typeof r === "number" && Number.isInteger(r) && r >= 0 && r <= 10;
  });
}

export function bandFor(total: number): Band {
  if (total >= 75) return "approved";
  if (total >= 50) return "conditional";
  return "not_approved";
}

/**
 * Score = sum of (rating / 10 x weight). With several Stage 3 reviewers,
 * each criterion's ratings are averaged first. Example from the proposal:
 * ratings 8, 7, 6, 9, 8 give 20 + 17.5 + 12 + 13.5 + 12 = 75.
 */
export function computeScore(all: Ratings[], version: number, scoredAt: string): ScoreResult {
  if (all.length === 0) throw new Error("No ratings to score");
  const breakdown = CRITERIA.map((c) => {
    const rating = round(all.reduce((sum, r) => sum + r[c.id as CriterionId], 0) / all.length, 2);
    const points = round((rating / 10) * c.weight, 2);
    return { criterion: c.id as CriterionId, label: c.label, weight: c.weight, rating, points };
  });
  const total = round(breakdown.reduce((sum, b) => sum + b.points, 0), 1);
  return { version, total, band: bandFor(total), breakdown, reviewers: all.length, scoredAt };
}

function round(value: number, places: number): number {
  const f = 10 ** places;
  return Math.round(value * f) / f;
}
