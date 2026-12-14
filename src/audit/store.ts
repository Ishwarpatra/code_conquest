import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import { GetCommand, PutCommand, QueryCommand, TransactWriteCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { AuditError, StaleWriteError } from "./errors";
import type { AuditEvent, Project, UserProfile } from "./model";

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
  getAuditEvents(projectId: string): Promise<AuditEvent[]>;
  getUser(id: string): Promise<UserProfile | undefined>;
  saveUser(user: UserProfile): Promise<void>;
  listUsers(): Promise<UserProfile[]>;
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
  private readonly auditEvents = new Map<string, AuditEvent[]>();

  async getProject(id: string) {
    const p = this.projects.get(id);
    return p ? structuredClone(p) : undefined;
  }

  async saveProject(project: Project) {
    const stored = this.projects.get(project.id);
    if ((stored?.rev ?? 0) !== project.rev || (!stored && project.rev !== 0)) throw new StaleWriteError();
    const next = { ...structuredClone(project), audit: [], rev: project.rev + 1 };
    assertProjectFits(next);
    const events = this.auditEvents.get(project.id) ?? [];
    events.push(...structuredClone(project.audit));
    this.auditEvents.set(project.id, events);
    this.projects.set(project.id, next);
    return structuredClone(next);
  }

  async listProjects() {
    return [...this.projects.values()].map((p) => structuredClone(p));
  }

  async getAuditEvents(projectId: string) {
    return structuredClone(this.auditEvents.get(projectId) ?? []);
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
}

/**
 * Project snapshots and user profiles share one table. Audit events live in
 * a separately keyed table and are transactionally appended with each
 * project revision.
 */
export class DynamoAuditStore implements AuditStore {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly auditEventsTableName = tableName,
    private readonly auditRetentionDays?: number,
  ) {}

  async getProject(id: string) {
    const res = await this.client.send(new GetCommand({ TableName: this.tableName, Key: { pk: `PROJECT#${id}`, sk: "META" }, ConsistentRead: true }));
    if (!res.Item) return undefined;
    const project = strip<Project>(res.Item);
    project.audit = (project.audit ?? []).map((event, index) => ({
      ...event,
      id: typeof event.id === "string" ? event.id : `legacy-${String(index).padStart(6, "0")}`,
    }));
    return project;
  }

  async saveProject(project: Project) {
    const legacyEvents = project.audit.filter((event) => event.id.startsWith("legacy-"));
    const newEvents = project.audit.filter((event) => !event.id.startsWith("legacy-"));
    if (newEvents.length > 99) {
      throw new AuditError(409, "too_many_audit_events", "A single update produced too many audit events to save atomically.");
    }
    await this.persistLegacyEvents(project.id, legacyEvents);
    const next: Project = { ...project, audit: [], rev: project.rev + 1 };
    assertProjectFits(next);
    try {
      await this.client.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: this.tableName,
                Item: { ...next, pk: `PROJECT#${project.id}`, sk: "META", gsi1pk: "PROJECT", gsi1sk: next.updatedAt },
                ConditionExpression: project.rev === 0 ? "attribute_not_exists(pk)" : "#rev = :rev",
                ...(project.rev === 0 ? {} : { ExpressionAttributeNames: { "#rev": "rev" }, ExpressionAttributeValues: { ":rev": project.rev } }),
              },
            },
            ...newEvents.map((event) => ({
              Put: {
                TableName: this.auditEventsTableName,
                Item: this.eventItem(project.id, event),
                ConditionExpression: "attribute_not_exists(pk)",
              },
            })),
          ],
        }),
      );
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException || (error instanceof Error && error.name === "TransactionCanceledException")) {
        throw new StaleWriteError();
      }
      throw error;
    }
    return next;
  }

  async listProjects() {
    return this.queryAll<Project>("PROJECT");
  }

  async getAuditEvents(projectId: string) {
    const stored = await this.queryAuditEvents(projectId);
    const project = await this.getProject(projectId);
    const events = new Map(stored.map((event) => [event.id, event]));
    for (const event of project?.audit ?? []) events.set(event.id, event);
    return [...events.values()].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  }

  private async queryAuditEvents(projectId: string) {
    const out: AuditEvent[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const res = await this.client.send(
        new QueryCommand({
          TableName: this.auditEventsTableName,
          KeyConditionExpression: "pk = :pk AND begins_with(sk, :event)",
          ExpressionAttributeValues: { ":pk": `PROJECT#${projectId}`, ":event": "EVENT#" },
          ScanIndexForward: true,
          ExclusiveStartKey: start,
        }),
      );
      for (const item of res.Items ?? []) {
        const { expiresAt: _expiresAt, ...event } = strip<AuditEvent & { expiresAt?: number }>(item);
        out.push(event);
      }
      start = res.LastEvaluatedKey;
    } while (start);
    return out;
  }

  private eventItem(projectId: string, event: AuditEvent) {
    return {
      ...event,
      ...(this.auditRetentionDays
        ? { expiresAt: Math.floor(Date.parse(event.at) / 1000) + this.auditRetentionDays * 86400 }
        : {}),
      pk: `PROJECT#${projectId}`,
      sk: `EVENT#${event.at}#${event.id}`,
    };
  }

  private async persistLegacyEvents(projectId: string, events: AuditEvent[]) {
    if (events.length === 0) return;
    const stored = new Set((await this.queryAuditEvents(projectId)).map((event) => event.id));
    const missing = events.filter((event) => !stored.has(event.id));
    for (let offset = 0; offset < missing.length; offset += 99) {
      const batch = missing.slice(offset, offset + 99);
      try {
        await this.client.send(
          new TransactWriteCommand({
            TransactItems: batch.map((event) => ({
              Put: {
                TableName: this.auditEventsTableName,
                Item: this.eventItem(projectId, event),
                ConditionExpression: "attribute_not_exists(pk)",
              },
            })),
          }),
        );
      } catch (error) {
        if (!(error instanceof Error && error.name === "TransactionCanceledException")) throw error;
        const nowStored = new Set((await this.queryAuditEvents(projectId)).map((event) => event.id));
        if (batch.some((event) => !nowStored.has(event.id))) throw error;
      }
    }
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
