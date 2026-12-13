import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { createFakeBackend } from "./fakeBackend";

const BASE = "https://api.example.test";

function client(fetch: typeof globalThis.fetch, token: string | null = null, extra = {}) {
  return createApiClient({ baseUrl: BASE, getAccessToken: async () => token, fetch, ...extra });
}

function reply(status: number, body: string | null, headers: Record<string, string> = {}) {
  return vi.fn<typeof fetch>(async () => new Response(body, { status, headers }));
}

async function caught(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    return error as ApiError;
  }
  throw new Error("expected the call to fail");
}

describe("API client: requests", () => {
  it("runs the full contract against a contract-faithful backend", async () => {
    const backend = createFakeBackend();
    const api = client(backend.fetch);

    await expect(api.health()).resolves.toEqual({ status: "ok" });
    await expect(api.listItems()).resolves.toEqual([]);

    const created = await api.createItem("  First  ");
    expect(created).toMatchObject({ title: "First" });
    expect(JSON.parse(backend.calls.at(-1)!.body!)).toEqual({ title: "First" });

    await expect(api.getItem(created.id)).resolves.toEqual(created);
    await expect(api.listItems()).resolves.toEqual([created]);
    await expect(api.deleteItem(created.id)).resolves.toBeUndefined();
    expect((await caught(api.getItem(created.id))).code).toBe("not_found");
  });

  it("sends the access token on every request, including /health", async () => {
    const backend = createFakeBackend({ requireAuth: true });
    const api = client(backend.fetch, "token-abc");

    await api.health();
    const item = await api.createItem("x");
    await api.listItems();
    await api.getItem(item.id);
    await api.deleteItem(item.id);

    expect(backend.calls).toHaveLength(5);
    for (const call of backend.calls) expect(call.authorization).toBe("Bearer token-abc");
  });

  it("sends no Authorization header when auth is disabled", async () => {
    const backend = createFakeBackend();
    await client(backend.fetch, null).listItems();
    expect(backend.calls[0]!.authorization).toBeNull();
  });

  it("refuses to call the API without a token when a token is required", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const error = await caught(client(fetch, null, { requireToken: true }).listItems());
    expect(error.code).toBe("not_signed_in");
    expect(error.isUnauthorized).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("asks for the token on each request so refreshed tokens are used", async () => {
    const backend = createFakeBackend({ requireAuth: true });
    let token = "token-one";
    const api = createApiClient({ baseUrl: BASE, getAccessToken: async () => token, fetch: backend.fetch });
    await api.listItems();
    token = "token-two";
    await api.listItems();
    expect(backend.calls.map((c) => c.authorization)).toEqual(["Bearer token-one", "Bearer token-two"]);
  });

  it("encodes item IDs in URLs", async () => {
    const fetch = reply(204, null);
    const api = client(fetch);
    await api.deleteItem("a/b c?#%");
    expect(String(fetch.mock.calls[0]![0])).toBe(`${BASE}/items/a%2Fb%20c%3F%23%25`);
  });

  it("joins a base URL with a trailing slash or a path prefix correctly", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ items: [] }));
    await createApiClient({ baseUrl: "https://x.test/prod///", getAccessToken: async () => null, fetch }).listItems();
    expect(String(fetch.mock.calls[0]![0])).toBe("https://x.test/prod/items");
  });

  it("sends JSON with a content type only when there is a body", async () => {
    const fetchSpy = vi.fn(createFakeBackend().fetch);
    const api = client(fetchSpy);
    await api.createItem("Hello");
    await api.listItems();
    const [post, get] = fetchSpy.mock.calls.map((call) => call[1]!);
    expect(new Headers(post!.headers).get("content-type")).toBe("application/json");
    expect(new Headers(get!.headers).get("content-type")).toBeNull();
    expect(post!.credentials).toBe("omit");
  });

  it("validates titles locally before sending (1 to 160 characters after trimming)", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const api = client(fetch);
    expect((await caught(api.createItem("   "))).code).toBe("title_must_be_1_to_160_characters");
    expect((await caught(api.createItem("x".repeat(161)))).code).toBe("title_must_be_1_to_160_characters");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects an empty item ID without calling the API", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    expect((await caught(client(fetch).getItem(""))).code).toBe("invalid_id");
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("API client: responses and errors", () => {
  it("treats DELETE 204 with an empty body as success", async () => {
    await expect(client(reply(204, null)).deleteItem("1")).resolves.toBeUndefined();
  });

  it("reads the error code from a JSON error body", async () => {
    const error = await caught(
      client(reply(400, '{"error":"title_must_be_1_to_160_characters"}')).createItem("ok"),
    );
    expect(error.status).toBe(400);
    expect(error.code).toBe("title_must_be_1_to_160_characters");
    expect(error.message).toMatch(/1 and 160/);
  });

  it("handles API Gateway's 401 body, which has no error code", async () => {
    const error = await caught(client(reply(401, '{"message":"Unauthorized"}'), "t").listItems());
    expect(error.code).toBe("unauthorized");
    expect(error.isUnauthorized).toBe(true);
  });

  it("handles non-JSON error bodies (an HTML 502 page)", async () => {
    const error = await caught(client(reply(502, "<html>Bad gateway</html>", { "content-type": "text/html" })).listItems());
    expect(error.status).toBe(502);
    expect(error.code).toBe("http_502");
    expect(error.message).toMatch(/HTTP 502/);
  });

  it("handles empty error bodies", async () => {
    const error = await caught(client(reply(500, "")).listItems());
    expect(error).toMatchObject({ status: 500, code: "http_500" });
    expect((await caught(client(reply(404, null)).getItem("x"))).isNotFound).toBe(true);
    expect((await caught(client(reply(429, null)).listItems())).code).toBe("too_many_requests");
  });

  it("reports a network or CORS failure as network_error", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new TypeError("Failed to fetch");
    });
    const error = await caught(client(fetch).health());
    expect(error).toMatchObject({ status: 0, code: "network_error" });
    expect(error.message).toMatch(/CORS/);
  });

  it("rejects 2xx responses that don't match the contract", async () => {
    expect((await caught(client(reply(200, "not json")).listItems())).code).toBe("invalid_response");
    expect((await caught(client(reply(200, '{"items":"nope"}')).listItems())).code).toBe("invalid_response");
    expect((await caught(client(reply(201, '{"item":{"id":1}}')).createItem("x"))).code).toBe("invalid_response");
    expect((await caught(client(reply(200, '{"status":"down"}')).health())).code).toBe("invalid_response");
  });

  it("drops malformed entries from a list response", async () => {
    const good = { id: "1", title: "t", createdAt: "a", updatedAt: "b" };
    const items = await client(reply(200, JSON.stringify({ items: [good, { id: 2 }, null] }))).listItems();
    expect(items).toEqual([good]);
  });

  it("passes caller aborts through as AbortError, not as an API error", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        }),
    );
    const controller = new AbortController();
    const pending = client(fetch).listItems(controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  it("times out slow requests", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("Timed out", "TimeoutError")));
        }),
    );
    const error = await caught(client(fetch, null, { timeoutMs: 20 }).listItems());
    expect(error.code).toBe("timeout");
  });
});
