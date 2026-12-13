import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";

export interface UploadTicket {
  /** The browser sends multipart/form-data: every field below, then the file as "file". */
  url: string;
  fields: Record<string, string>;
  maxBytes: number;
  expiresAt: string;
}

export interface FileStorage {
  createUpload(key: string, maxBytes: number): Promise<UploadTicket>;
  getBytes(key: string): Promise<Uint8Array>;
  deleteObject(key: string): Promise<void>;
  putJson(key: string, value: unknown): Promise<void>;
  getJson<T>(key: string): Promise<T>;
}

export const UPLOAD_EXTENSIONS = [".zip", ".tar.gz", ".tgz", ".ipynb", ".py", ".r", ".sql", ".js", ".ts", ".java", ".scala", ".go", ".md", ".txt", ".json", ".yaml", ".yml", ".toml", ".cfg", ".ini"];

export function isAcceptedUpload(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return UPLOAD_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** Keeps the original extension; drops anything path-like or odd. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "upload";
  const cleaned = base.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(-100);
  return cleaned || "upload";
}

export function uploadKey(projectId: string, version: number, fileName: string): string {
  return `uploads/${projectId}/v${version}/${safeFileName(fileName)}`;
}

export function parseUploadKey(key: string): { projectId: string; version: number; fileName: string } | null {
  const m = /^uploads\/([A-Za-z0-9-]+)\/v(\d+)\/([^/]+)$/.exec(key);
  return m ? { projectId: m[1]!, version: Number(m[2]), fileName: m[3]! } : null;
}

export class S3FileStorage implements FileStorage {
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
  ) {}

  async createUpload(key: string, maxBytes: number): Promise<UploadTicket> {
    const expires = 600;
    // A presigned POST lets S3 itself enforce the size limit and exact key.
    const { url, fields } = await createPresignedPost(this.client, {
      Bucket: this.bucket,
      Key: key,
      Conditions: [["content-length-range", 1, maxBytes], ["eq", "$key", key]],
      Expires: expires,
    });
    return { url, fields, maxBytes, expiresAt: new Date(Date.now() + expires * 1000).toISOString() };
  }

  async getBytes(key: string): Promise<Uint8Array> {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if (!res.Body) throw new Error(`Empty object ${key}`);
    return res.Body.transformToByteArray();
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async putJson(key: string, value: unknown): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: JSON.stringify(value), ContentType: "application/json" }),
    );
  }

  async getJson<T>(key: string): Promise<T> {
    const bytes = await this.getBytes(key);
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  }
}

/** In-memory storage for tests and the local dev server. */
export class MemoryFileStorage implements FileStorage {
  readonly objects = new Map<string, Uint8Array>();
  readonly tickets = new Map<string, { key: string; maxBytes: number }>();

  constructor(private readonly uploadUrl = "http://localhost:3000/local-upload") {}

  async createUpload(key: string, maxBytes: number): Promise<UploadTicket> {
    const token = crypto.randomUUID();
    this.tickets.set(token, { key, maxBytes });
    return { url: this.uploadUrl, fields: { key, token }, maxBytes, expiresAt: new Date(Date.now() + 600_000).toISOString() };
  }

  /** What S3 does when the browser posts the form: check the ticket, size and key. */
  acceptUpload(token: string, key: string, bytes: Uint8Array): { ok: true } | { ok: false; reason: string } {
    const ticket = this.tickets.get(token);
    if (!ticket || ticket.key !== key) return { ok: false, reason: "invalid upload ticket" };
    if (bytes.length < 1 || bytes.length > ticket.maxBytes) return { ok: false, reason: "file too large" };
    this.tickets.delete(token);
    this.objects.set(key, bytes);
    return { ok: true };
  }

  async getBytes(key: string) {
    const b = this.objects.get(key);
    if (!b) throw new Error(`No object ${key}`);
    return b;
  }

  async deleteObject(key: string) {
    this.objects.delete(key);
  }

  async putJson(key: string, value: unknown) {
    this.objects.set(key, new TextEncoder().encode(JSON.stringify(value)));
  }

  async getJson<T>(key: string) {
    return JSON.parse(new TextDecoder().decode(await this.getBytes(key))) as T;
  }
}
