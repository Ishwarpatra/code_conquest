import { createHash } from "node:crypto";
import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { AuditError } from "./errors";
import type { AuditStore } from "./store";

/**
 * Per-user and per-visitor limits, enforced inside the API on top of API Gateway's own throttling.
 * API Gateway throttling protects the whole API; these protect one user from using up everyone's share
 * and cap the two things that cost money: AI analysis runs and stored projects.
 */
export interface Limits {
  /** Any change (POST, PUT, PATCH, DELETE) by one signed-in user, per minute. */
  writesPerMinute: number;
  /** New projects plus new versions by one user, per day. Each one starts a Bedrock analysis. */
  submissionsPerDay: number;
  /** Anonymous evidence-page views from one network address, per minute. */
  publicViewsPerMinute: number;
  /** Projects one student can own at the same time. */
  projectsPerOwner: number;
  /** Versions (re-uploads) one project can have. */
  versionsPerProject: number;
}

export const DEFAULT_LIMITS: Limits = {
  writesPerMinute: 60,
  submissionsPerDay: 10,
  publicViewsPerMinute: 30,
  projectsPerOwner: 25,
  versionsPerProject: 10,
};

const MINUTE = 60;
const DAY = 24 * 60 * 60;

export const WINDOWS = { minute: MINUTE, day: DAY } as const;

/** A short, one-way label for a visitor so the counter table never stores a raw IP address. */
export function visitorKey(event: APIGatewayProxyEventV2): string {
  const ip = event.requestContext?.http?.sourceIp ?? "unknown";
  return createHash("sha256").update(ip).digest("hex").slice(0, 16);
}

/**
 * Counts one use of `key` in the current window and refuses the request once `limit` is exceeded.
 * If the counter itself fails (for example a DynamoDB hiccup) the request goes through: a broken
 * limiter should not take the whole site down.
 */
export async function enforce(
  store: AuditStore,
  opts: { key: string; limit: number; windowSeconds: number; nowMs: number; message: string },
): Promise<void> {
  let used: number;
  try {
    used = await store.hit(opts.key, opts.windowSeconds, opts.nowMs);
  } catch (error) {
    console.warn("rate limiter unavailable, allowing request", error instanceof Error ? error.name : "error");
    return;
  }
  if (used > opts.limit) {
    const elapsed = Math.floor(opts.nowMs / 1000) % opts.windowSeconds;
    throw new AuditError(429, "rate_limited", opts.message, Math.max(1, opts.windowSeconds - elapsed));
  }
}
