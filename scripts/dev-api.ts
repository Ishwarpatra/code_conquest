/**
 * Local codeconquest API: the real Lambda handler and pipeline, with
 * in-memory storage and no AWS account needed. Demo-user sign-in only.
 *
 *   pnpm dev:api                    # heuristic analyser, http://localhost:3000
 *   ANALYZER=bedrock pnpm dev:api   # real Bedrock calls with your local AWS credentials
 *
 * Data lives in memory and is gone when the process stops.
 */
import http from "node:http";
import { Readable } from "node:stream";
import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import { backgroundDispatch } from "../src/audit/ai-tasks";
import { HeuristicAnalyzer, type Analyzer } from "../src/audit/analyzer";
import { createAuditApi } from "../src/audit/api";
import { BedrockAnalyzer } from "../src/audit/bedrock";
import { runPipeline } from "../src/audit/pipeline";
import { MemoryFileStorage } from "../src/audit/storage";
import { MemoryAuditStore } from "../src/audit/store";
import { createHandler } from "../src/handler";
import type { ItemRecord } from "../src/model";
import type { ItemRepository } from "../src/repository";

const PORT = Number(process.env.PORT ?? 3000);
const ORIGINS = (process.env.CORS_ORIGINS ?? "http://localhost:5173,http://localhost:4173").split(",").map((o) => o.trim());
const DELAY = Number(process.env.PIPELINE_DELAY_MS ?? 700);
const MAX_UPLOAD_BYTES = Number(process.env.MAX_UPLOAD_MB ?? 20) * 1024 * 1024;

const analyzer: Analyzer =
  process.env.ANALYZER === "bedrock"
    ? new BedrockAnalyzer(new BedrockRuntimeClient({}), process.env.BEDROCK_MODEL_ID ?? "global.anthropic.claude-haiku-5-5")
    : new HeuristicAnalyzer();

class MemoryItems implements ItemRepository {
  private readonly items = new Map<string, ItemRecord>();
  async list(o: string) {
    return [...this.items.entries()].filter(([k]) => k.startsWith(`${o}:`)).map(([, v]) => v);
  }
  async get(o: string, id: string) {
    return this.items.get(`${o}:${id}`);
  }
  async create(o: string, item: ItemRecord) {
    this.items.set(`${o}:${item.id}`, item);
  }
  async delete(o: string, id: string) {
    return this.items.delete(`${o}:${id}`);
  }
}

const store = new MemoryAuditStore();
const storage = new MemoryFileStorage(`http://localhost:${PORT}/local-upload`);
const newId = () => crypto.randomUUID();
const pipelineDeps = { store, storage, analyzer, now: () => new Date().toISOString(), newId, maxUploadBytes: MAX_UPLOAD_BYTES };
// Verdict, council phases and fix suggestions run shortly after the request returns, like the real background Lambda.
// AI_DELAY_MS lets the robot judge and the council animations play with the fast heuristic analyser.
const AI_DELAY = Number(process.env.AI_DELAY_MS ?? (process.env.ANALYZER === "bedrock" ? 0 : 4000));
const audit = createAuditApi({ store, storage, authMode: "demo", maxUploadBytes: MAX_UPLOAD_BYTES, dispatch: backgroundDispatch(pipelineDeps, AI_DELAY) });
const handler = createHandler(new MemoryItems(), { audit });

function cors(req: http.IncomingMessage, res: http.ServerResponse) {
  const origin = req.headers.origin ?? "";
  if (ORIGINS.includes(origin)) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("access-control-allow-headers", "authorization,content-type,x-demo-user");
    res.setHeader("access-control-allow-methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.setHeader("access-control-max-age", "3600");
    res.setHeader("vary", "origin");
  }
}

/** Stands in for the S3 presigned POST endpoint plus the S3 → Step Functions trigger. */
async function localUpload(req: http.IncomingMessage, res: http.ServerResponse) {
  const request = new Request(`http://localhost${req.url}`, {
    method: "POST",
    headers: req.headers as Record<string, string>,
    body: Readable.toWeb(req) as ReadableStream,
    duplex: "half",
  } as RequestInit);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    res.writeHead(400).end("Expected multipart/form-data");
    return;
  }
  const file = form.get("file");
  const key = String(form.get("key") ?? "");
  const token = String(form.get("token") ?? "");
  if (!(file instanceof Blob)) {
    res.writeHead(400).end("Missing file");
    return;
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const accepted = storage.acceptUpload(token, key, bytes);
  if (!accepted.ok) {
    res.writeHead(accepted.reason === "file too large" ? 400 : 403, { "content-type": "application/xml" }).end(`<Error><Message>${accepted.reason}</Message></Error>`);
    return;
  }
  res.writeHead(204).end();
  console.log(`[pipeline] ${key} (${bytes.length} bytes) with ${analyzer.name}`);
  void runPipeline(pipelineDeps, key, bytes.length, DELAY).catch((error) => console.error("[pipeline] crashed", error));
}

http
  .createServer(async (req, res) => {
    cors(req, res);
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      if (url.pathname === "/local-upload" && req.method === "POST") return await localUpload(req, res);

      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers[k.toLowerCase()] = v;
      const out = await handler({
        version: "2.0",
        routeKey: "$default",
        rawPath: url.pathname,
        rawQueryString: url.search.slice(1),
        headers,
        body: chunks.length ? Buffer.concat(chunks).toString("utf8") : undefined,
        isBase64Encoded: false,
        requestContext: { http: { method: req.method ?? "GET", path: url.pathname } },
      } as unknown as APIGatewayProxyEventV2);
      res.writeHead(out.statusCode ?? 200, out.headers as http.OutgoingHttpHeaders).end(out.body ?? "");
    } catch (error) {
      console.error(error);
      res.writeHead(500, { "content-type": "application/json" }).end('{"error":"internal_error"}');
    }
  })
  .listen(PORT, "localhost", () => {
    console.log(`codeconquest local API on http://localhost:${PORT}`);
    console.log(`  analyser: ${analyzer.name}; CORS: ${ORIGINS.join(", ")}`);
    console.log("  demo sign-in only; data is in memory");
  });
