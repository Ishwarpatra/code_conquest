import { describe, expect, it, vi } from "vitest";
import { createApiClient, uploadFile } from "../src/api/client";
import { ApiError } from "../src/api/errors";

const BASE = "https://api.example.test";
const project = { id: "p/1", name: "x" };

function client(fetch: typeof globalThis.fetch, headers: Record<string, string> = {}) {
  return createApiClient({ baseUrl: `${BASE}/`, getHeaders: async () => headers, fetch });
}
const reply = (status: number, body: string | null) => vi.fn<typeof fetch>(async () => new Response(body, { status }));

async function caught(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError);
    return e as ApiError;
  }
  throw new Error("expected failure");
}

describe("API client", () => {
  it("sends uploads to the proxy address when one is set, keeping the signed fields", async () => {
    const upload = { url: "https://bucket.s3.ap-south-2.amazonaws.com/", fields: { key: "k", Policy: "p" }, maxBytes: 10, expiresAt: "" };
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ project, upload }));
    const plain = await client(fetch).createProject({ name: "n", description: "d", fileName: "a.zip", fileSize: 1 });
    expect(plain.upload.url).toBe(upload.url);
    const api = createApiClient({ baseUrl: BASE, getHeaders: async () => ({}), fetch, uploadUrl: "https://site.test/upload/" });
    const proxied = await api.newVersion("p/1", { fileName: "a.zip", fileSize: 1 });
    expect(proxied.upload).toEqual({ ...upload, url: "https://site.test/upload/" });
  });

  it("sends the identity headers on every call, and none on /config", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ project, user: {}, users: [], projects: [] }));
    const api = client(fetch, { "X-Demo-User": "demo-legal" });
    await api.me();
    await api.listProjects();
    await api.getProject("p/1");
    await api.config();
    const headers = fetch.mock.calls.map((c) => new Headers(c[1]!.headers).get("x-demo-user"));
    expect(headers).toEqual(["demo-legal", "demo-legal", "demo-legal", null]);
  });

  it("sends a Cognito bearer token when given one", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ user: {} }));
    await client(fetch, { Authorization: "Bearer abc" }).me();
    expect(new Headers(fetch.mock.calls[0]![1]!.headers).get("authorization")).toBe("Bearer abc");
  });

  it("encodes IDs and uses the right method and body for each action", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ project }, { status: 201 }));
    const api = client(fetch);
    await api.advance("a/b c", { convene: true });
    await api.updateFinding("a/b", "f 1", { status: "dismissed", reason: "n/a" });
    await api.suggestFix("p", "f/2");
    await api.answerCouncil("p", [{ questionId: "q", answer: "a" }]);
    await api.retry("p");
    const calls = fetch.mock.calls.map((c) => [c[1]!.method, String(c[0]), c[1]!.body]);
    expect(calls).toEqual([
      ["POST", `${BASE}/projects/a%2Fb%20c/advance`, JSON.stringify({ convene: true })],
      ["PATCH", `${BASE}/projects/a%2Fb/findings/f%201`, JSON.stringify({ status: "dismissed", reason: "n/a" })],
      ["POST", `${BASE}/projects/p/findings/f%2F2/suggest`, JSON.stringify({})],
      ["POST", `${BASE}/projects/p/council/answers`, JSON.stringify({ answers: [{ questionId: "q", answer: "a" }] })],
      ["POST", `${BASE}/projects/p/retry`, JSON.stringify({})],
    ]);
  });

  it("keeps the API's error code and its explanation", async () => {
    const e = await caught(client(reply(409, '{"error":"not_ready","message":"The judge has not approved yet."}')).advance("p"));
    expect(e).toMatchObject({ status: 409, code: "not_ready", message: "The judge has not approved yet." });
  });

  it("handles bodies that aren't JSON, and API Gateway's 401", async () => {
    expect(await caught(client(reply(502, "<html>bad gateway</html>")).listProjects())).toMatchObject({ code: "http_502" });
    expect((await caught(client(reply(401, '{"message":"Unauthorized"}')).me())).isUnauthorized).toBe(true);
    expect(await caught(client(reply(200, "nope")).me())).toMatchObject({ code: "invalid_response" });
    expect(await caught(client(reply(200, '{"projects":"x"}')).listProjects())).toMatchObject({ code: "invalid_response" });
  });

  it("reports network and CORS failures plainly", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new TypeError("Failed to fetch");
    });
    const e = await caught(client(fetch).config());
    expect(e.code).toBe("network_error");
    expect(e.message).toMatch(/CORS/);
  });
});

class FakeXhr {
  static last: FakeXhr;
  method = "";
  url = "";
  body: FormData | null = null;
  status = 0;
  responseText = "";
  timeout = 0;
  upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  constructor() {
    FakeXhr.last = this;
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  send(body: FormData) {
    this.body = body;
  }
}

describe("direct upload", () => {
  const ticket = { url: "https://bucket.s3.test/", fields: { key: "uploads/p/v1/a.ipynb", Policy: "x", "X-Amz-Signature": "y" }, maxBytes: 100, expiresAt: "" };
  const make = () => new FakeXhr() as unknown as XMLHttpRequest;

  it("posts the signed fields first and the file last, reporting progress", async () => {
    const progress: number[] = [];
    const pending = uploadFile(ticket, new File(["abc"], "a.ipynb"), (f) => progress.push(f), make);
    const x = FakeXhr.last;
    expect([x.method, x.url]).toEqual(["POST", "https://bucket.s3.test/"]);
    expect([...x.body!.keys()]).toEqual(["key", "Policy", "X-Amz-Signature", "file"]);
    x.upload.onprogress!({ lengthComputable: true, loaded: 1, total: 2 });
    x.status = 204;
    x.onload!();
    await pending;
    expect(progress).toEqual([0.5, 1]);
  });

  it("refuses files over the limit before sending, and maps S3's size error", async () => {
    await expect(uploadFile(ticket, new File([new Uint8Array(101)], "big.zip"), undefined, make)).rejects.toMatchObject({ code: "file_too_large" });
    const pending = uploadFile(ticket, new File(["a"], "a.zip"), undefined, make);
    FakeXhr.last.status = 400;
    FakeXhr.last.responseText = "<Error><Code>EntityTooLarge</Code></Error>";
    FakeXhr.last.onload!();
    await expect(pending).rejects.toMatchObject({ code: "file_too_large" });
  });
});
