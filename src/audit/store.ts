import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import { GetCommand, PutCommand, QueryCommand, UpdateCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { AuditError, StaleWriteError } from "./errors";
import type { Project, UserProfile } from "./model";

// Leave headroom below DynamoDB's 400 KiB limit for its native attribute encoding.
export const MAX_PROJECT_ITEM_BYTES = 350 * 1024;

function assertProjectFits(project: Project): void {
  const item = {
    ...project,
    pk: `PROJECT#${project.id}`,
    sk: "META",
    gsi1pk: "PROJECT",
    gsi1sk: project.updatedAt,
  };
  if (Buffer.byteLength(JSON.stringify(item), "utf8") > MAX_PROJECT_ITEM_BYTES) {
    throw new AuditError(409, "project_too_large", "This project record has reached its safe storage limit. No change was saved; retain the report and continue in a new project.");
  }
}

export interface AuditStore {
  getProject(id: string): Promise<Project | undefined>;
  /** Writes only if the stored revision still equals `project.rev`; stores rev + 1. */
  saveProject(project: Project): Promise<Project>;
  listProjects(): Promise<Project[]>;
  getUser(id: string): Promise<UserProfile | undefined>;
  saveUser(user: UserProfile): Promise<void>;
  listUsers(): Promise<UserProfile[]>;
  /**
   * Adds one to the usage counter for `key` in the current time window and returns the new count.
   * Counters expire on their own shortly after their window ends.
   */
  hit(key: string, windowSeconds: number, nowMs: number): Promise<number>;
}

/** Load, change, save; retries when another writer got there first. */
export async function updateProject(
  store: AuditStore,
  id: string,
  change: (project: Project) => Project | null,
): Promise<Project | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await store.getProject(id);
    if (!current) return null;
    const next = change(current);
    if (!next) return null;
    try {
      return await store.saveProject(next);
    } catch (error) {
      if (!(error instanceof StaleWriteError) || attempt === 3) throw error;
    }
  }
  return null;
}

export class MemoryAuditStore implements AuditStore {
  private readonly projects = new Map<string, Project>();
  private readonly users = new Map<string, UserProfile>();

  async getProject(id: string) {
    const p = this.projects.get(id);
    return p ? structuredClone(p) : undefined;
  }

  async saveProject(project: Project) {
    const stored = this.projects.get(project.id);
    if ((stored?.rev ?? 0) !== project.rev || (!stored && project.rev !== 0)) throw new StaleWriteError();
    const next = { ...structuredClone(project), rev: project.rev + 1 };
    assertProjectFits(next);
    this.projects.set(project.id, next);
    return structuredClone(next);
  }

  async listProjects() {
    return [...this.projects.values()].map((p) => structuredClone(p));
  }

  async getUser(id: string) {
    const u = this.users.get(id);
    return u ? { ...u, stages: [...u.stages] } : undefined;
  }

  async saveUser(user: UserProfile) {
    this.users.set(user.id, { ...user, stages: [...user.stages] });
  }

  async listUsers() {
    return [...this.users.values()].map((u) => ({ ...u, stages: [...u.stages] }));
  }

  private readonly counters = new Map<string, number>();

  async hit(key: string, windowSeconds: number, nowMs: number) {
    const slot = `${key}#${Math.floor(nowMs / 1000 / windowSeconds)}`;
    const next = (this.counters.get(slot) ?? 0) + 1;
    this.counters.set(slot, next);
    return next;
  }
}

/**
 * Single-table layout:
 *   project: pk=PROJECT#<id>, sk=META,    gsi1pk=PROJECT, gsi1sk=<updatedAt>
 *   user:    pk=USER#<id>,    sk=PROFILE, gsi1pk=USER,    gsi1sk=<name>
 * Each project (with its findings, questions, reviews and audit log) is one
 * item, so stage rules are enforced atomically with a revision check.
 */
export class DynamoAuditStore implements AuditStore {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
    /** Small table for usage counters (the "Redis-like" part). Defaults to the main table. */
    private readonly counterTable: string = tableName,
  ) {}

  async getProject(id: string) {
    const res = await this.client.send(new GetCommand({ TableName: this.tableName, Key: { pk: `PROJECT#${id}`, sk: "META" }, ConsistentRead: true }));
    return res.Item ? strip<Project>(res.Item) : undefined;
  }

  async saveProject(project: Project) {
    const next: Project = { ...project, rev: project.rev + 1 };
    assertProjectFits(next);
    try {
      await this.client.send(
        new PutCommand({
          TableName: this.tableName,
          Item: { ...next, pk: `PROJECT#${project.id}`, sk: "META", gsi1pk: "PROJECT", gsi1sk: next.updatedAt },
          ConditionExpression: project.rev === 0 ? "attribute_not_exists(pk)" : "#rev = :rev",
          ...(project.rev === 0 ? {} : { ExpressionAttributeNames: { "#rev": "rev" }, ExpressionAttributeValues: { ":rev": project.rev } }),
        }),
      );
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) throw new StaleWriteError();
      throw error;
    }
    return next;
  }

  async listProjects() {
    return this.queryAll<Project>("PROJECT");
  }

  async getUser(id: string) {
    const res = await this.client.send(new GetCommand({ TableName: this.tableName, Key: { pk: `USER#${id}`, sk: "PROFILE" } }));
    return res.Item ? strip<UserProfile>(res.Item) : undefined;
  }

  async saveUser(user: UserProfile) {
    await this.client.send(
      new PutCommand({ TableName: this.tableName, Item: { ...user, pk: `USER#${user.id}`, sk: "PROFILE", gsi1pk: "USER", gsi1sk: user.name.toLowerCase() } }),
    );
  }

  async listUsers() {
    return this.queryAll<UserProfile>("USER");
  }

  /**
   * Usage counters (what Redis INCR + EXPIRE would do): pk=RATE#<key>#<window number>, sk=COUNT, kept in their
   * own small table. `expiresAt` (epoch seconds) lets DynamoDB's TTL delete each one after its window.
   */
  async hit(key: string, windowSeconds: number, nowMs: number) {
    const windowNumber = Math.floor(nowMs / 1000 / windowSeconds);
    const res = await this.client.send(
      new UpdateCommand({
        TableName: this.counterTable,
        Key: { pk: `RATE#${key}#${windowNumber}`, sk: "COUNT" },
        UpdateExpression: "ADD hits :one SET expiresAt = :exp",
        ExpressionAttributeValues: { ":one": 1, ":exp": (windowNumber + 1) * windowSeconds + 3600 },
        ReturnValues: "UPDATED_NEW",
      }),
    );
    return Number(res.Attributes?.hits ?? 1);
  }

  private async queryAll<T>(kind: string): Promise<T[]> {
    const out: T[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const res = await this.client.send(
        new QueryCommand({
          TableName: this.tableName,
          IndexName: "gsi1",
          KeyConditionExpression: "gsi1pk = :k",
          ExpressionAttributeValues: { ":k": kind },
          ScanIndexForward: false,
          ExclusiveStartKey: start,
        }),
      );
      for (const item of res.Items ?? []) out.push(strip<T>(item));
      start = res.LastEvaluatedKey;
    } while (start && out.length < 2000);
    return out;
  }
}

function strip<T>(item: Record<string, unknown>): T {
  const { pk: _pk, sk: _sk, gsi1pk: _a, gsi1sk: _b, ...rest } = item;
  return rest as T;
}
