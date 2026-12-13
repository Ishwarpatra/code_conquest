import { describe, expect, it } from "vitest";
import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { createHandler } from "../src/handler";
import type { ItemRecord } from "../src/model";
import type { ItemRepository } from "../src/repository";

class MemoryItemRepository implements ItemRepository {
  private readonly items = new Map<string, ItemRecord>();

  private key(ownerId: string, id: string): string {
    return `${ownerId}:${id}`;
  }

  async list(ownerId: string): Promise<ItemRecord[]> {
    return [...this.items.entries()]
      .filter(([key]) => key.startsWith(`${ownerId}:`))
      .map(([, item]) => item);
  }

  async get(ownerId: string, id: string): Promise<ItemRecord | undefined> {
    return this.items.get(this.key(ownerId, id));
  }

  async create(ownerId: string, item: ItemRecord): Promise<void> {
    this.items.set(this.key(ownerId, item.id), item);
  }

  async delete(ownerId: string, id: string): Promise<boolean> {
    return this.items.delete(this.key(ownerId, id));
  }
}

function apiEvent(
  method: string,
  path: string,
  body?: string,
  subject?: string,
): APIGatewayProxyEventV2 {
  return {
    version: "2.0",
    routeKey: "$default",
    rawPath: path,
    rawQueryString: "",
    headers: {},
    requestContext: {
      accountId: "test-account",
      apiId: "test-api",
      domainName: "example.test",
      domainPrefix: "example",
      http: {
        method,
        path,
        protocol: "HTTP/1.1",
        sourceIp: "127.0.0.1",
        userAgent: "vitest",
      },
      requestId: "test-request",
      routeKey: "$default",
      stage: "$default",
      time: "2026-01-01T00:00:00Z",
      timeEpoch: 1,
      ...(subject ? { authorizer: { jwt: { claims: { sub: subject, iss: "test" } } } } : {}),
    },
    isBase64Encoded: false,
    ...(body === undefined ? {} : { body }),
  } as unknown as APIGatewayProxyEventV2;
}

function jsonBody(result: { body?: string }): unknown {
  return JSON.parse(result.body ?? "null") as unknown;
}

describe("API handler", () => {
  const now = () => new Date("2026-01-02T03:04:05.000Z");

  it("returns a health response without touching the repository", async () => {
    const repository = new MemoryItemRepository();
    const handler = createHandler(repository, { now });
    const result = await handler(apiEvent("GET", "/health"));

    expect(result.statusCode).toBe(200);
    expect(jsonBody(result)).toEqual({ status: "ok" });
  });

  it("creates and lists items with stable timestamps", async () => {
    const repository = new MemoryItemRepository();
    const handler = createHandler(repository, { now, createId: () => "item-1" });

    const created = await handler(apiEvent("POST", "/items", JSON.stringify({ title: "  A starter task  " }), "user-1"));
    expect(created.statusCode).toBe(201);
    expect(jsonBody(created)).toEqual({
      item: {
        id: "item-1",
        title: "A starter task",
        createdAt: "2026-01-02T03:04:05.000Z",
        updatedAt: "2026-01-02T03:04:05.000Z",
      },
    });

    const listed = await handler(apiEvent("GET", "/items", undefined, "user-1"));
    expect(listed.statusCode).toBe(200);
    expect(jsonBody(listed)).toEqual({ items: [jsonBody(created) && (jsonBody(created) as { item: ItemRecord }).item] });
  });

  it("keeps user data in separate logical partitions", async () => {
    const repository = new MemoryItemRepository();
    const handler = createHandler(repository, { now, createId: () => "item-1" });

    await handler(apiEvent("POST", "/items", JSON.stringify({ title: "Private to user one" }), "user-1"));
    const userTwoList = await handler(apiEvent("GET", "/items", undefined, "user-2"));

    expect(jsonBody(userTwoList)).toEqual({ items: [] });
  });

  it("rejects malformed JSON and invalid titles", async () => {
    const repository = new MemoryItemRepository();
    const handler = createHandler(repository, { now });

    const malformed = await handler(apiEvent("POST", "/items", "{"));
    expect(malformed.statusCode).toBe(400);
    expect(jsonBody(malformed)).toEqual({ error: "invalid_json" });

    const missingTitle = await handler(apiEvent("POST", "/items", JSON.stringify({ title: "  " })));
    expect(missingTitle.statusCode).toBe(400);
    expect(jsonBody(missingTitle)).toEqual({ error: "title_must_be_1_to_160_characters" });

    const oversizedTitle = await handler(apiEvent("POST", "/items", JSON.stringify({ title: "x".repeat(161) })));
    expect(oversizedTitle.statusCode).toBe(400);
  });

  it("returns not-found for missing items and deletes existing items", async () => {
    const repository = new MemoryItemRepository();
    const handler = createHandler(repository, { now, createId: () => "item-1" });

    expect((await handler(apiEvent("GET", "/items/missing"))).statusCode).toBe(404);
    await handler(apiEvent("POST", "/items", JSON.stringify({ title: "Delete me" })));

    const deleted = await handler(apiEvent("DELETE", "/items/item-1"));
    expect(deleted.statusCode).toBe(204);
    expect(await handler(apiEvent("GET", "/items/item-1"))).toMatchObject({ statusCode: 404 });
  });

  it("returns 405 for a known path with an unsupported method", async () => {
    const handler = createHandler(new MemoryItemRepository(), { now });
    const result = await handler(apiEvent("PUT", "/items"));

    expect(result.statusCode).toBe(405);
    expect(jsonBody(result)).toEqual({ error: "method_not_allowed" });
  });
});
