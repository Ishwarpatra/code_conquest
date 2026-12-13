import { checkTitle } from "../validation";
import { ApiError, isAbortError } from "./errors";
import { isItem, type HealthStatus, type Item, type ItemsApi } from "./types";

export interface ApiClientOptions {
  /** CDK ApiUrl output, without a trailing slash. */
  baseUrl: string;
  /**
   * Returns the current Cognito access token, or null when auth is disabled.
   * Called before every request so refreshed tokens are always used.
   */
  getAccessToken: () => Promise<string | null>;
  /** When true, a request without a token fails locally instead of hitting the API. */
  requireToken?: boolean;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

interface RequestOptions {
  body?: unknown;
  signal?: AbortSignal | undefined;
  expect: "json" | "empty";
}

export function createApiClient(options: ApiClientOptions): ItemsApi {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const timeoutMs = options.timeoutMs ?? 15_000;
  const doFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));

  async function request(method: string, path: string, req: RequestOptions): Promise<unknown> {
    const token = await options.getAccessToken();
    if (options.requireToken && !token) throw new ApiError(0, "not_signed_in");

    const headers: Record<string, string> = { Accept: "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (req.body !== undefined) headers["Content-Type"] = "application/json";

    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = req.signal ? AbortSignal.any([req.signal, timeout]) : timeout;

    let response: Response;
    try {
      // The caller may have cancelled while we were waiting for the token.
      signal.throwIfAborted();
      response = await doFetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: req.body === undefined ? null : JSON.stringify(req.body),
        signal,
        // Cognito tokens travel in the Authorization header, never cookies.
        credentials: "omit",
        cache: "no-store",
      });
    } catch (error) {
      if (req.signal?.aborted) throw req.signal.reason ?? error;
      if (timeout.aborted) throw new ApiError(0, "timeout");
      if (isAbortError(error)) throw error;
      throw new ApiError(0, "network_error");
    }

    // Read as text first: error bodies may be empty, HTML from a proxy, or JSON.
    let text = "";
    try {
      text = await response.text();
    } catch {
      text = "";
    }
    const data = parseJson(text);

    if (!response.ok) throw errorFromResponse(response.status, data);
    if (req.expect === "empty") return undefined;
    if (data === undefined) throw new ApiError(response.status, "invalid_response");
    return data;
  }

  function itemPath(id: string): string {
    if (typeof id !== "string" || id.length === 0) throw new ApiError(0, "invalid_id");
    return `/items/${encodeURIComponent(id)}`;
  }

  function unwrapItem(data: unknown, status = 200): Item {
    const item = (data as { item?: unknown } | null)?.item;
    if (!isItem(item)) throw new ApiError(status, "invalid_response");
    return item;
  }

  return {
    async health(signal) {
      const data = await request("GET", "/health", { signal, expect: "json" });
      if ((data as { status?: unknown }).status !== "ok") throw new ApiError(200, "invalid_response");
      return data as HealthStatus;
    },

    async listItems(signal) {
      const data = await request("GET", "/items", { signal, expect: "json" });
      const items = (data as { items?: unknown }).items;
      if (!Array.isArray(items)) throw new ApiError(200, "invalid_response");
      return items.filter(isItem);
    },

    async createItem(title, signal) {
      const check = checkTitle(title);
      if (!check.ok) throw new ApiError(0, "title_must_be_1_to_160_characters", check.message);
      const data = await request("POST", "/items", { body: { title: check.value }, signal, expect: "json" });
      return unwrapItem(data, 201);
    },

    async getItem(id, signal) {
      const data = await request("GET", itemPath(id), { signal, expect: "json" });
      return unwrapItem(data);
    },

    async deleteItem(id, signal) {
      await request("DELETE", itemPath(id), { signal, expect: "empty" });
    },
  };
}

function parseJson(text: string): unknown {
  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function errorFromResponse(status: number, data: unknown): ApiError {
  const body = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
  if (typeof body.error === "string" && body.error) return new ApiError(status, body.error);
  // API Gateway's JWT authorizer answers 401 with {"message":"Unauthorized"}.
  if (status === 401) return new ApiError(status, "unauthorized");
  if (status === 403) return new ApiError(status, "forbidden");
  if (status === 404) return new ApiError(status, "not_found");
  if (status === 429) return new ApiError(status, "too_many_requests");
  return new ApiError(status, `http_${status}`);
}
