import { ApiError, isAbortError } from "./errors";
import type { FindingInput, PlatformConfig, Project, ProjectSummary, PublicEvidence, Report, UploadTicket, UserProfile } from "./types";

export interface ApiClientOptions {
  /** CDK ApiUrl output, without a trailing slash. */
  baseUrl: string;
  /**
   * Identity headers for each request: `Authorization: Bearer <access token>`
   * with Cognito, or `X-Demo-User` in demo mode. Called per request so
   * refreshed tokens are always used.
   */
  getHeaders: () => Promise<Record<string, string>>;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /**
   * Sends uploads here instead of the bucket address in the ticket, for a
   * proxy on the site's own address. Presigned POST forms do not sign the
   * host, so the same fields stay valid.
   */
  uploadUrl?: string;
}

type Body = Record<string, unknown> | undefined;

export function createApiClient(options: ApiClientOptions) {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const timeoutMs = options.timeoutMs ?? 20_000;
  const doFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));

  async function request<T>(method: string, path: string, body?: Body, signal?: AbortSignal, auth = true): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json", ...(auth ? await options.getHeaders() : {}) };
    if (body !== undefined) headers["Content-Type"] = "application/json";

    const timeout = AbortSignal.timeout(timeoutMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let response: Response;
    try {
      combined.throwIfAborted();
      response = await doFetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? null : JSON.stringify(body),
        signal: combined,
        credentials: "omit",
        cache: "no-store",
      });
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? error;
      if (timeout.aborted) throw new ApiError(0, "timeout");
      if (isAbortError(error)) throw error;
      throw new ApiError(0, "network_error");
    }

    // Read as text first: error bodies may be empty, HTML from a proxy, or JSON.
    const text = await response.text().catch(() => "");
    let data: unknown;
    try {
      data = text.trim() ? JSON.parse(text) : undefined;
    } catch {
      data = undefined;
    }
    if (!response.ok) throw errorFrom(response.status, data);
    if (data === undefined || typeof data !== "object" || data === null) throw new ApiError(response.status, "invalid_response");
    return data as T;
  }

  const enc = encodeURIComponent;
  const projectOf = async (p: Promise<{ project?: Project }>) => {
    const r = await p;
    if (!r.project || typeof r.project.id !== "string") throw new ApiError(200, "invalid_response");
    return r.project;
  };
  const withUploadUrl = async (p: Promise<{ project: Project; upload: UploadTicket }>) => {
    const r = await p;
    return options.uploadUrl && r.upload ? { ...r, upload: { ...r.upload, url: `${options.uploadUrl.replace(/\/+$/, "")}/` } } : r;
  };

  return {
    config: (signal?: AbortSignal) => request<PlatformConfig>("GET", "/config", undefined, signal, false),
    me: async (signal?: AbortSignal) => (await request<{ user: UserProfile }>("GET", "/me", undefined, signal)).user,
    updateMe: async (input: { name: string; title?: string }) => (await request<{ user: UserProfile }>("PUT", "/me", input)).user,
    users: async (signal?: AbortSignal) => (await request<{ users: UserProfile[] }>("GET", "/users", undefined, signal)).users,
    updateUser: async (id: string, input: { role?: string; title?: string }) =>
      (await request<{ user: UserProfile }>("PUT", `/users/${enc(id)}`, input)).user,

    listProjects: async (signal?: AbortSignal) => {
      const r = await request<{ projects?: unknown }>("GET", "/projects", undefined, signal);
      if (!Array.isArray(r.projects)) throw new ApiError(200, "invalid_response");
      return r.projects as ProjectSummary[];
    },
    createProject: (input: { name: string; description: string; fileName: string; fileSize: number; humanReview?: boolean }) =>
      withUploadUrl(request<{ project: Project; upload: UploadTicket }>("POST", "/projects", input)),
    getProject: (id: string, signal?: AbortSignal) => projectOf(request("GET", `/projects/${enc(id)}`, undefined, signal)),
    newVersion: (id: string, input: { fileName: string; fileSize: number }) =>
      withUploadUrl(request<{ project: Project; upload: UploadTicket }>("POST", `/projects/${enc(id)}/versions`, input)),
    answer: (id: string, answers: { questionId: string; answer: string }[]) =>
      projectOf(request("POST", `/projects/${enc(id)}/answers`, { answers })),
    /** Insights → Judge, or Judge approved → Council. `convene` opens a council on the fast track too. */
    advance: (id: string, input: { convene?: boolean } = {}) => projectOf(request("POST", `/projects/${enc(id)}/advance`, input)),
    answerCouncil: (id: string, answers: { questionId: string; answer: string }[]) =>
      projectOf(request("POST", `/projects/${enc(id)}/council/answers`, { answers })),
    /** The optional human gate: a reviewer or admin accepts the AI result or sends it back with a reason. */
    decideHuman: (id: string, input: { decision: "accept" | "reject"; comment?: string }) =>
      projectOf(request("POST", `/projects/${enc(id)}/human-review`, input)),
    /** Runs a failed background AI step again. */
    retry: (id: string) => projectOf(request("POST", `/projects/${enc(id)}/retry`, {})),
    addFinding: (id: string, input: FindingInput) => projectOf(request("POST", `/projects/${enc(id)}/findings`, input as unknown as Body)),
    updateFinding: (id: string, findingId: string, input: { status: "open" | "dismissed"; reason?: string }) =>
      projectOf(request("PATCH", `/projects/${enc(id)}/findings/${enc(findingId)}`, input)),
    /** "Help me fix this": starts a short AI-written fix; the project polls until it is done. */
    suggestFix: (id: string, findingId: string) => projectOf(request("POST", `/projects/${enc(id)}/findings/${enc(findingId)}/suggest`, {})),
    report: async (id: string, signal?: AbortSignal) => (await request<{ report: Report }>("GET", `/projects/${enc(id)}/report`, undefined, signal)).report,

    /** The student switches their public evidence page on or off. */
    share: (id: string) => projectOf(request("PUT", `/projects/${enc(id)}/share`)),
    unshare: (id: string) => projectOf(request("DELETE", `/projects/${enc(id)}/share`)),
    /** Public: no sign-in, so no identity headers are sent. */
    evidence: async (token: string, signal?: AbortSignal) => {
      const r = await request<{ evidence?: PublicEvidence }>("GET", `/public/evidence/${enc(token)}`, undefined, signal, false);
      if (!r.evidence || typeof r.evidence.project?.name !== "string") throw new ApiError(200, "invalid_response");
      return r.evidence;
    },
  };
}

export type AuditApi = ReturnType<typeof createApiClient>;

function errorFrom(status: number, data: unknown): ApiError {
  const body = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
  const message = typeof body.message === "string" && body.message ? body.message : undefined;
  if (typeof body.error === "string" && body.error) return new ApiError(status, body.error, message);
  if (status === 401) return new ApiError(status, "unauthorized");
  if (status === 403) return new ApiError(status, "forbidden");
  if (status === 404) return new ApiError(status, "not_found");
  if (status === 409) return new ApiError(status, "conflict");
  if (status === 429) return new ApiError(status, "too_many_requests");
  return new ApiError(status, `http_${status}`);
}

/**
 * Sends the file straight to storage with the presigned form: every ticket
 * field first, the file last (S3 requires that order). Uses XHR because
 * fetch has no upload progress events.
 */
export function uploadFile(
  ticket: UploadTicket,
  file: File,
  onProgress?: (fraction: number) => void,
  xhrFactory: () => XMLHttpRequest = () => new XMLHttpRequest(),
): Promise<void> {
  if (file.size > ticket.maxBytes) return Promise.reject(new ApiError(0, "file_too_large"));
  const form = new FormData();
  for (const [k, v] of Object.entries(ticket.fields)) form.append(k, v);
  form.append("file", file);
  return new Promise((resolve, reject) => {
    const xhr = xhrFactory();
    xhr.open("POST", ticket.url);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(1);
        resolve();
      } else {
        const tooLarge = /EntityTooLarge|too large/i.test(xhr.responseText ?? "");
        reject(new ApiError(xhr.status, tooLarge ? "file_too_large" : "upload_failed"));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, "network_error"));
    xhr.ontimeout = () => reject(new ApiError(0, "timeout"));
    xhr.timeout = 10 * 60_000;
    xhr.send(form);
  });
}
