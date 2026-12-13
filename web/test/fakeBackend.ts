import type { Item } from "../src/api/types";

/**
 * An in-memory stand-in for the deployed API that follows
 * docs/frontend-contract.md: same routes, status codes, error codes and
 * per-owner partitions. With `requireAuth`, it behaves like the API Gateway
 * JWT authorizer: no valid bearer token -> 401 {"message":"Unauthorized"}.
 * Tokens look like "token-<sub>".
 */
export function createFakeBackend({ requireAuth = false } = {}) {
  const partitions = new Map<string, Map<string, Item>>();
  const calls: { method: string; url: string; authorization: string | null; body: string | null }[] = [];
  let nextId = 1;
  let clock = Date.parse("2026-01-01T00:00:00.000Z");
  const overrides: { match: (method: string, path: string) => boolean; respond: () => Response | Promise<Response> }[] = [];

  function partition(owner: string) {
    let p = partitions.get(owner);
    if (!p) partitions.set(owner, (p = new Map()));
    return p;
  }

  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === "string" ? init.body : null;
    calls.push({ method, url: url.toString(), authorization: headers.get("authorization"), body });

    if (init?.signal?.aborted) throw new DOMException("Aborted", "AbortError");

    const override = overrides.findIndex((o) => o.match(method, url.pathname));
    if (override >= 0) {
      const [o] = overrides.splice(override, 1);
      return o!.respond();
    }

    let owner = "public";
    if (requireAuth) {
      const match = /^Bearer token-(.+)$/.exec(headers.get("authorization") ?? "");
      if (!match) return json(401, { message: "Unauthorized" });
      owner = match[1]!;
    }
    const items = partition(owner);
    const path = url.pathname.replace(/\/$/, "") || "/";

    if (method === "GET" && path === "/health") return json(200, { status: "ok" });
    if (method === "GET" && path === "/items") return json(200, { items: [...items.values()] });
    if (method === "POST" && path === "/items") {
      let parsed: unknown;
      try {
        parsed = body ? JSON.parse(body) : undefined;
      } catch {
        return json(400, { error: "invalid_json" });
      }
      const raw = (parsed as { title?: unknown } | undefined)?.title;
      const title = typeof raw === "string" ? raw.trim() : "";
      if (title.length < 1 || title.length > 160) return json(400, { error: "title_must_be_1_to_160_characters" });
      clock += 60_000;
      const at = new Date(clock).toISOString();
      const item: Item = { id: `id-${nextId++}`, title, createdAt: at, updatedAt: at };
      items.set(item.id, item);
      return json(201, { item });
    }
    const match = /^\/items\/([^/]+)$/.exec(path);
    if (match && method === "GET") {
      const item = items.get(decodeURIComponent(match[1]!));
      return item ? json(200, { item }) : json(404, { error: "not_found" });
    }
    if (match && method === "DELETE") {
      const removed = items.delete(decodeURIComponent(match[1]!));
      return removed ? new Response(null, { status: 204 }) : json(404, { error: "not_found" });
    }
    return json(404, { error: "not_found" });
  };

  return {
    fetch,
    calls,
    seed(owner: string, titles: string[]) {
      for (const title of titles) {
        clock += 60_000;
        const at = new Date(clock).toISOString();
        const item = { id: `id-${nextId++}`, title, createdAt: at, updatedAt: at };
        partition(owner).set(item.id, item);
      }
    },
    items(owner = "public") {
      return [...partition(owner).values()];
    },
    /** The next request matching method + path gets this response instead. */
    respondOnce(method: string, path: string | RegExp, respond: () => Response | Promise<Response>) {
      overrides.push({
        match: (m, p) => m === method && (typeof path === "string" ? p === path : path.test(p)),
        respond,
      });
    },
  };
}
