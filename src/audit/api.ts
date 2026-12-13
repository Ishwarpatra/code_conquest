import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { AuditError, invalid, notFound } from "./errors";
import { buildEvidence, parseShareToken, tokenMatches } from "./evidence";
import { EXTRACT_LIMITS } from "./extract";
import { DEFAULT_LIMITS, enforce, visitorKey, WINDOWS, type Limits } from "./limits";
import { CRITERIA, STAGE_INFO, type Project, type UserProfile } from "./model";
import { isAcceptedUpload, uploadKey, type FileStorage } from "./storage";
import { updateProject, type AuditStore } from "./store";
import { adminUpdateUser, DEMO_USERS, resolveActor, seedDemoUsers, updateOwnProfile, type AuthMode } from "./users";
import {
  addFinding,
  answerQuestions,
  assertCanView,
  canView,
  createProject,
  defaultAssignments,
  disableShare,
  enableShare,
  setAssignments,
  startVersion,
  submitReview,
  updateFinding,
  type Ctx,
} from "./workflow";

export interface AuditApiDeps {
  store: AuditStore;
  storage: FileStorage;
  authMode: AuthMode;
  now?: () => Date;
  newId?: () => string;
  maxUploadBytes?: number;
  /** Overrides for the per-user and per-visitor limits (see limits.ts). Tests use small values. */
  limits?: Partial<Limits>;
}

type Result = APIGatewayProxyStructuredResultV2;

const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const json = (statusCode: number, body: unknown): Result => ({ statusCode, headers, body: JSON.stringify(body) });

export const AUDIT_PATH = /^\/(me|users|projects|config|public)(\/|$)/;

/** Public pages must never be indexed, cached, or leak the link through the Referer header. */
const publicHeaders = { ...headers, "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer" };

function body(event: APIGatewayProxyEventV2): Record<string, unknown> {
  if (!event.body) return {};
  const raw = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
  if (Buffer.byteLength(raw, "utf8") > 64 * 1024) throw new AuditError(413, "payload_too_large", "Request body is too large.");
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error();
    return parsed as Record<string, unknown>;
  } catch {
    throw new AuditError(400, "invalid_json", "Request body must be a JSON object.");
  }
}

/** The list view: enough for the dashboard, without the heavy arrays. */
function summary(p: Project, viewer: UserProfile) {
  const stage = p.status === "stage1" ? "1" : p.status === "stage2" ? "2" : p.status === "stage3" ? "3" : null;
  const awaitingMe =
    !!stage &&
    p.assignments[stage].includes(viewer.id) &&
    !p.reviews.some((r) => r.version === p.version && String(r.stage) === stage && r.reviewerId === viewer.id);
  return {
    id: p.id,
    name: p.name,
    ownerId: p.ownerId,
    ownerName: p.ownerName,
    version: p.version,
    status: p.status,
    progress: p.progress,
    progressLabel: p.progressLabel,
    openFindings: p.findings.filter((f) => f.version === p.version && f.status === "open").length,
    highFindings: p.findings.filter((f) => f.version === p.version && f.status === "open" && f.severity === "high").length,
    score: p.score ? { total: p.score.total, band: p.score.band } : null,
    awaitingMe,
    updatedAt: p.updatedAt,
    createdAt: p.createdAt,
  };
}

function view(p: Project) {
  const { pendingUploadKey: _k, rev: _r, ...rest } = p;
  return rest;
}

function report(p: Project) {
  return {
    project: { id: p.id, name: p.name, description: p.description, ownerName: p.ownerName, version: p.version, status: p.status, file: p.file ?? null },
    score: p.score ?? null,
    criteria: CRITERIA,
    insights: p.insights ?? null,
    findings: p.findings,
    questions: p.questions,
    decisions: p.reviews,
    audit: p.audit,
    generatedAt: new Date().toISOString(),
  };
}

export function createAuditApi(deps: AuditApiDeps) {
  const now = () => (deps.now ? deps.now() : new Date()).toISOString();
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const maxUploadBytes = deps.maxUploadBytes ?? EXTRACT_LIMITS.maxUploadBytes;
  const limits: Limits = { ...DEFAULT_LIMITS, ...deps.limits };
  const nowMs = () => (deps.now ? deps.now() : new Date()).getTime();
  let seeded = false;

  /** One new project or version = one AI analysis, so this is the limit that protects the Bedrock bill. */
  const countSubmission = (actor: UserProfile) =>
    enforce(deps.store, {
      key: `submit#${actor.id}`,
      limit: limits.submissionsPerDay,
      windowSeconds: WINDOWS.day,
      nowMs: nowMs(),
      message: `You can submit up to ${limits.submissionsPerDay} projects or new versions per day. Try again tomorrow.`,
    });

  async function users(): Promise<UserProfile[]> {
    return deps.store.listUsers();
  }

  async function loadVisible(id: string, actor: UserProfile): Promise<Project> {
    const p = await deps.store.getProject(id);
    if (!p) throw notFound("Project not found.");
    assertCanView(p, actor);
    return p;
  }

  async function mutate(id: string, actor: UserProfile, change: (p: Project, ctx: Ctx) => Project): Promise<Project> {
    const ctx: Ctx = { actor, now: now(), newId };
    await loadVisible(id, actor);
    const saved = await updateProject(deps.store, id, (p) => ({ ...change(p, ctx), updatedAt: ctx.now }));
    if (!saved) throw notFound("Project not found.");
    return saved;
  }

  function fileInput(input: Record<string, unknown>) {
    const fileName = typeof input.fileName === "string" ? input.fileName : "";
    const fileSize = Number(input.fileSize);
    if (!fileName || !isAcceptedUpload(fileName)) {
      throw new AuditError(400, "unsupported_file_type", "Upload a .zip, .tar.gz, .ipynb or source file.");
    }
    if (!Number.isFinite(fileSize) || fileSize <= 0) throw invalid("fileSize must be the file's size in bytes.");
    if (fileSize > maxUploadBytes) throw new AuditError(400, "file_too_large", `Files must be ${Math.round(maxUploadBytes / 1024 / 1024)} MB or smaller.`);
    return fileName;
  }

  async function route(event: APIGatewayProxyEventV2, method: string, path: string): Promise<Result> {
    if (method === "GET" && path === "/config") {
      return json(200, {
        authMode: deps.authMode,
        maxUploadBytes,
        criteria: CRITERIA,
        stages: STAGE_INFO,
        // Demo identities are fictional and public by design; empty when Cognito is on.
        demoUsers: deps.authMode === "demo" ? DEMO_USERS : [],
      });
    }

    // The one route that needs no sign-in: a student's own, revocable, read-only evidence page.
    const publicMatch = /^\/public\/evidence\/([^/]+)$/.exec(path);
    if (publicMatch && method === "GET") {
      // Anonymous, so the only handle is the visitor's (hashed) address.
      await enforce(deps.store, {
        key: `public#${visitorKey(event)}`,
        limit: limits.publicViewsPerMinute,
        windowSeconds: WINDOWS.minute,
        nowMs: nowMs(),
        message: "Too many requests. Please wait a moment and try again.",
      });
      const parsed = parseShareToken(decodeURIComponent(publicMatch[1]!));
      const project = parsed ? await deps.store.getProject(parsed.projectId) : undefined;
      const evidence =
        parsed && project?.share && tokenMatches(project.share.token, `${parsed.projectId}.${parsed.secret}`) ? buildEvidence(project) : null;
      // One answer for unknown, revoked, stale and wrong-secret links, so nothing can be probed.
      if (!evidence) return { statusCode: 404, headers: publicHeaders, body: JSON.stringify({ error: "not_found", message: "This evidence page is not available." }) };
      return { statusCode: 200, headers: publicHeaders, body: JSON.stringify({ evidence }) };
    }

    if (deps.authMode === "demo" && !seeded) {
      await seedDemoUsers(deps.store, now());
      seeded = true;
    }
    const actor = await resolveActor(event, deps.authMode, deps.store, now());

    if (method !== "GET") {
      await enforce(deps.store, {
        key: `write#${actor.id}`,
        limit: limits.writesPerMinute,
        windowSeconds: WINDOWS.minute,
        nowMs: nowMs(),
        message: "You are making changes too quickly. Please wait a moment and try again.",
      });
    }

    if (path === "/me") {
      if (method === "GET") return json(200, { user: actor });
      if (method === "PUT") {
        const next = updateOwnProfile(actor, body(event), now());
        await deps.store.saveUser(next);
        return json(200, { user: next });
      }
    }

    if (path === "/users" && method === "GET") {
      if (actor.role === "team") throw new AuditError(403, "forbidden", "Only reviewers and admins can list users.");
      return json(200, { users: (await users()).sort((a, b) => a.name.localeCompare(b.name)) });
    }

    const userMatch = /^\/users\/([^/]+)$/.exec(path);
    if (userMatch && method === "PUT") {
      const target = await deps.store.getUser(decodeURIComponent(userMatch[1]!));
      if (!target) throw notFound("User not found.");
      const next = adminUpdateUser(actor, target, body(event), now());
      await deps.store.saveUser(next);
      return json(200, { user: next });
    }

    if (path === "/projects") {
      if (method === "GET") {
        const all = await deps.store.listProjects();
        const visible = all.filter((p) => canView(p, actor)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        return json(200, { projects: visible.map((p) => summary(p, actor)) });
      }
      if (method === "POST") {
        if (actor.role !== "team" && actor.role !== "admin") {
          throw new AuditError(403, "forbidden", "Only project teams can submit projects.");
        }
        const input = body(event);
        const fileName = fileInput(input);
        const owned = (await deps.store.listProjects()).filter((p) => p.ownerId === actor.id).length;
        if (owned >= limits.projectsPerOwner) {
          throw new AuditError(409, "project_limit", `You already have ${owned} projects, the maximum is ${limits.projectsPerOwner}.`);
        }
        await countSubmission(actor);
        const ctx: Ctx = { actor, now: now(), newId };
        let project = createProject(ctx, { name: input.name, description: input.description }, defaultAssignments(await users(), actor.id));
        const key = uploadKey(project.id, project.version, fileName);
        project = { ...project, pendingUploadKey: key };
        const saved = await deps.store.saveProject(project);
        const upload = await deps.storage.createUpload(key, maxUploadBytes);
        return json(201, { project: view(saved), upload });
      }
    }

    const m = /^\/projects\/([^/]+)(?:\/([a-z]+)(?:\/([^/]+))?)?$/.exec(path);
    if (m) {
      const id = decodeURIComponent(m[1]!);
      const sub = m[2];
      const subId = m[3] ? decodeURIComponent(m[3]) : undefined;

      if (!sub && method === "GET") return json(200, { project: view(await loadVisible(id, actor)) });

      if (sub === "versions" && method === "POST" && !subId) {
        const fileName = fileInput(body(event));
        const current = await loadVisible(id, actor);
        if (current.status !== "awaiting_upload" && current.version >= limits.versionsPerProject) {
          throw new AuditError(409, "version_limit", `A project can have up to ${limits.versionsPerProject} versions. Start a new project to continue.`);
        }
        await countSubmission(actor);
        const bump = current.status !== "awaiting_upload";
        const key = uploadKey(id, current.version + (bump ? 1 : 0), fileName);
        const saved = await mutate(id, actor, (p, ctx) => startVersion(p, ctx, key, p.status !== "awaiting_upload"));
        const upload = await deps.storage.createUpload(key, maxUploadBytes);
        return json(201, { project: view(saved), upload });
      }

      if (sub === "answers" && method === "POST" && !subId) {
        const input = body(event);
        return json(200, { project: view(await mutate(id, actor, (p, ctx) => answerQuestions(p, ctx, input.answers))) });
      }

      if (sub === "reviews" && method === "POST" && !subId) {
        const input = body(event);
        return json(201, { project: view(await mutate(id, actor, (p, ctx) => submitReview(p, ctx, input))) });
      }

      if (sub === "findings" && method === "POST" && !subId) {
        const input = body(event);
        return json(201, { project: view(await mutate(id, actor, (p, ctx) => addFinding(p, ctx, input))) });
      }

      if (sub === "findings" && method === "PATCH" && subId) {
        const input = body(event);
        return json(200, { project: view(await mutate(id, actor, (p, ctx) => updateFinding(p, ctx, subId, input))) });
      }

      if (sub === "assignments" && method === "PUT" && !subId) {
        const input = body(event);
        const all = await users();
        return json(200, { project: view(await mutate(id, actor, (p, ctx) => setAssignments(p, ctx, input, all))) });
      }

      if (sub === "share" && method === "PUT" && !subId) {
        return json(200, { project: view(await mutate(id, actor, (p, ctx) => enableShare(p, ctx))) });
      }

      if (sub === "share" && method === "DELETE" && !subId) {
        return json(200, { project: view(await mutate(id, actor, (p, ctx) => disableShare(p, ctx))) });
      }

      if (sub === "report" && method === "GET" && !subId) {
        return json(200, { report: report(await loadVisible(id, actor)) });
      }
    }

    throw new AuditError(404, "not_found", "Route not found.");
  }

  return {
    async handle(event: APIGatewayProxyEventV2, method: string, path: string): Promise<Result> {
      try {
        return await route(event, method, path);
      } catch (error) {
        if (error instanceof AuditError) {
          const res = json(error.statusCode, { error: error.code, message: error.message });
          if (error.retryAfterSeconds) res.headers = { ...res.headers, "retry-after": String(error.retryAfterSeconds) };
          return res;
        }
        throw error;
      }
    },
  };
}

export type AuditApi = ReturnType<typeof createAuditApi>;
