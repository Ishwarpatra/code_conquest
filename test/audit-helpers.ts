import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "fflate";

export function event(
  method: string,
  path: string,
  options: { body?: unknown; demoUser?: string; claims?: Record<string, unknown> } = {},
): APIGatewayProxyEventV2 {
  return {
    version: "2.0",
    routeKey: "$default",
    rawPath: path,
    rawQueryString: "",
    headers: options.demoUser ? { "x-demo-user": options.demoUser } : {},
    requestContext: {
      http: { method, path, protocol: "HTTP/1.1", sourceIp: "127.0.0.1", userAgent: "vitest" },
      ...(options.claims ? { authorizer: { jwt: { claims: options.claims } } } : {}),
    },
    isBase64Encoded: false,
    ...(options.body === undefined ? {} : { body: typeof options.body === "string" ? options.body : JSON.stringify(options.body) }),
  } as unknown as APIGatewayProxyEventV2;
}

export function parse<T = Record<string, unknown>>(result: { body?: string }): T {
  return JSON.parse(result.body ?? "null") as T;
}

export function sample(name: string): Uint8Array {
  return new Uint8Array(readFileSync(join(__dirname, "..", "samples", name)));
}

/** Minimal ustar writer for tests. */
export function tarGz(entries: { name: string; data: string | Uint8Array; type?: string }[]): Uint8Array {
  const blocks: Uint8Array[] = [];
  const enc = new TextEncoder();
  for (const e of entries) {
    const data = typeof e.data === "string" ? enc.encode(e.data) : e.data;
    const header = new Uint8Array(512);
    header.set(enc.encode(e.name.slice(0, 100)), 0);
    header.set(enc.encode("0000644\0"), 100);
    header.set(enc.encode(`${data.length.toString(8).padStart(11, "0")}\0`), 124);
    header.set(enc.encode("00000000000\0"), 136);
    header[156] = (e.type ?? "0").charCodeAt(0);
    header.set(enc.encode("ustar\0"), 257);
    header.fill(32, 148, 156);
    let sum = 0;
    for (const b of header) sum += b;
    header.set(enc.encode(`${sum.toString(8).padStart(6, "0")}\0 `), 148);
    blocks.push(header);
    const padded = new Uint8Array(Math.ceil(data.length / 512) * 512);
    padded.set(data);
    blocks.push(padded);
  }
  blocks.push(new Uint8Array(1024));
  const total = blocks.reduce((n, b) => n + b.length, 0);
  const tar = new Uint8Array(total);
  let o = 0;
  for (const b of blocks) {
    tar.set(b, o);
    o += b.length;
  }
  return gzipSync(tar);
}
