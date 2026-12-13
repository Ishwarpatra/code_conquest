import { randomUUID } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from "aws-lambda";
import { LambdaClient } from "@aws-sdk/client-lambda";
import { S3Client } from "@aws-sdk/client-s3";
import type { ItemRecord } from "./model";
import { DynamoItemRepository, type ItemRepository } from "./repository";
import { AUDIT_PATH, createAuditApi, type AuditApi } from "./audit/api";
import { lambdaDispatch } from "./audit/dispatch";
import { DynamoAuditStore } from "./audit/store";
import { S3FileStorage } from "./audit/storage";

const responseHeaders = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
};

type RequestContextWithOptionalJwt = APIGatewayProxyEventV2["requestContext"] & {
  authorizer?: { jwt?: { claims?: Record<string, unknown> } };
};

function jsonResponse(
  statusCode: number,
  body: unknown,
): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers: responseHeaders,
    body: JSON.stringify(body),
  };
}

function ownerFor(event: APIGatewayProxyEventV2): string {
  const context = event.requestContext as RequestContextWithOptionalJwt;
  const subject = context.authorizer?.jwt?.claims?.sub;
  return typeof subject === "string" && subject.length > 0 ? subject : "public";
}

function requestPath(event: APIGatewayProxyEventV2): string {
  return event.rawPath || event.requestContext.http.path || "/";
}

function parseBody(event: APIGatewayProxyEventV2): unknown {
  if (!event.body) return undefined;
  const body = event.isBase64Encoded
    ? Buffer.from(event.body, "base64").toString("utf8")
    : event.body;

  if (Buffer.byteLength(body, "utf8") > 16_384) {
    throw new RangeError("Request body is too large");
  }

  return JSON.parse(body) as unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createHandler(
  repository: ItemRepository,
  dependencies: { now?: () => Date; createId?: () => string; audit?: AuditApi } = {},
): (event: APIGatewayProxyEventV2) => Promise<APIGatewayProxyStructuredResultV2> {
  const now = dependencies.now ?? (() => new Date());
  const createId = dependencies.createId ?? randomUUID;

  return async (event) => {
    const method = event.requestContext.http.method.toUpperCase();
    const path = requestPath(event).replace(/\/$/, "") || "/";
    const ownerId = ownerFor(event);

    if (method === "GET" && path === "/health") {
      return jsonResponse(200, { status: "ok" });
    }

    if (dependencies.audit && AUDIT_PATH.test(path)) {
      return dependencies.audit.handle(event, method, path);
    }

    if (method === "GET" && path === "/items") {
      const items = await repository.list(ownerId);
      return jsonResponse(200, { items });
    }

    if (method === "POST" && path === "/items") {
      let body: unknown;
      try {
        body = parseBody(event);
      } catch (error) {
        const statusCode = error instanceof RangeError ? 413 : 400;
        return jsonResponse(statusCode, { error: statusCode === 413 ? "payload_too_large" : "invalid_json" });
      }

      const title = isRecord(body) && typeof body.title === "string" ? body.title.trim() : "";
      if (title.length < 1 || title.length > 160) {
        return jsonResponse(400, { error: "title_must_be_1_to_160_characters" });
      }

      const timestamp = now().toISOString();
      const item: ItemRecord = {
        id: createId(),
        title,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await repository.create(ownerId, item);
      return jsonResponse(201, { item });
    }

    const match = path.match(/^\/items\/([^/]+)$/);
    if (match && method === "GET") {
      const item = await repository.get(ownerId, decodeURIComponent(match[1]));
      return item ? jsonResponse(200, { item }) : jsonResponse(404, { error: "not_found" });
    }

    if (match && method === "DELETE") {
      const removed = await repository.delete(ownerId, decodeURIComponent(match[1]));
      return removed ? { statusCode: 204, headers: responseHeaders } : jsonResponse(404, { error: "not_found" });
    }

    if (path === "/items" || match) {
      return jsonResponse(405, { error: "method_not_allowed" });
    }

    return jsonResponse(404, { error: "not_found" });
  };
}

const tableName = process.env.TABLE_NAME;
const client = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});
const repository = new DynamoItemRepository(client, tableName ?? "missing-table-name");

// The audit platform routes are enabled when the stack provides their resources.
const audit =
  process.env.AUDIT_TABLE_NAME && process.env.UPLOAD_BUCKET_NAME
    ? createAuditApi({
        store: new DynamoAuditStore(client, process.env.AUDIT_TABLE_NAME, process.env.LIMITS_TABLE_NAME),
        storage: new S3FileStorage(new S3Client({}), process.env.UPLOAD_BUCKET_NAME),
        authMode: process.env.AUTH_MODE === "cognito" ? "cognito" : "demo",
        maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES) || undefined,
        // The judge's verdict, council phases and fix suggestions run on the pipeline Lambda.
        dispatch: process.env.PIPELINE_FUNCTION_NAME ? lambdaDispatch(new LambdaClient({}), process.env.PIPELINE_FUNCTION_NAME) : undefined,
      })
    : undefined;

export const handler = createHandler(repository, { audit });
