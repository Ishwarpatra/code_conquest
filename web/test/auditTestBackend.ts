import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inlineDispatch } from "../../src/audit/ai-tasks";
import { createAuditApi } from "../../src/audit/api";
import { HeuristicAnalyzer } from "../../src/audit/analyzer";
import { runPipeline } from "../../src/audit/pipeline";
import { MemoryFileStorage } from "../../src/audit/storage";
import { MemoryAuditStore } from "../../src/audit/store";

export const ROOT = join(__dirname, "..", "..");

export function sampleFile(name: string): File {
  return new File([readFileSync(join(ROOT, "samples", name))], name, { type: "application/json" });
}

export async function createInMemoryAuditBackend() {
  const store = new MemoryAuditStore();
  const storage = new MemoryFileStorage("https://uploads.test/");
  let nextId = 0;
  const newId = () => `id-${++nextId}`;
  const deps = { store, storage, analyzer: new HeuristicAnalyzer(), now: () => new Date().toISOString(), newId };
  // AI steps (judge, council, fix help) run inside the request here, where AWS would run them in a background Lambda.
  const audit = createAuditApi({ store, storage, authMode: "demo", newId, dispatch: inlineDispatch(deps) });
  const calls: { method: string; path: string; user: string | null }[] = [];
  const overrides: {
    match: (method: string, path: string) => boolean;
    respond: () => Response | Promise<Response>;
  }[] = [];

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers);
    calls.push({ method, path: url.pathname, user: headers.get("x-demo-user") });

    const overrideIndex = overrides.findIndex((entry) => entry.match(method, url.pathname));
    if (overrideIndex >= 0) {
      const [entry] = overrides.splice(overrideIndex, 1);
      return entry!.respond();
    }

    const event = {
      rawPath: url.pathname,
      headers: Object.fromEntries(headers.entries()),
      body: typeof init?.body === "string" ? init.body : undefined,
      isBase64Encoded: false,
      requestContext: { http: { method, path: url.pathname } },
    };
    const result = await audit.handle(event as never, method, url.pathname);
    return new Response(result.body ?? null, { status: result.statusCode ?? 200 });
  };

  class UploadXhr {
    upload = { onprogress: null as null | ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) };
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    ontimeout: (() => void) | null = null;
    status = 0;
    responseText = "";
    timeout = 0;
    open() {}
    async send(form: FormData) {
      const file = form.get("file");
      if (!(file instanceof File)) {
        this.status = 400;
        this.onload?.();
        return;
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const accepted = storage.acceptUpload(String(form.get("token")), String(form.get("key")), bytes);
      this.status = accepted.ok ? 204 : 403;
      if (accepted.ok) await runPipeline(deps, String(form.get("key")), bytes.length);
      this.onload?.();
    }
  }

  return {
    fetch,
    UploadXhr,
    calls,
    respondOnce(method: string, path: string | RegExp, respond: () => Response | Promise<Response>) {
      overrides.push({
        match: (actualMethod, actualPath) =>
          actualMethod === method && (typeof path === "string" ? actualPath === path : path.test(actualPath)),
        respond,
      });
    },
  };
}
