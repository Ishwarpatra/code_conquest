import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  DeleteCommand,
} from "@aws-sdk/lib-dynamodb";
import type { ItemRecord } from "./model";

export interface ItemRepository {
  list(ownerId: string): Promise<ItemRecord[]>;
  get(ownerId: string, id: string): Promise<ItemRecord | undefined>;
  create(ownerId: string, item: ItemRecord): Promise<void>;
  delete(ownerId: string, id: string): Promise<boolean>;
}

interface StoredItem extends ItemRecord {
  pk: string;
  sk: string;
}

function partitionKey(ownerId: string): string {
  return `USER#${ownerId}`;
}

function sortKey(id: string): string {
  return `ITEM#${id}`;
}

function toItem(record: Record<string, unknown> | undefined): ItemRecord | undefined {
  if (
    !record ||
    typeof record.id !== "string" ||
    typeof record.title !== "string" ||
    typeof record.createdAt !== "string" ||
    typeof record.updatedAt !== "string"
  ) {
    return undefined;
  }

  return {
    id: record.id,
    title: record.title,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export class DynamoItemRepository implements ItemRepository {
  constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async list(ownerId: string): Promise<ItemRecord[]> {
    const result = await this.client.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "#pk = :pk AND begins_with(#sk, :prefix)",
        ExpressionAttributeNames: { "#pk": "pk", "#sk": "sk" },
        ExpressionAttributeValues: {
          ":pk": partitionKey(ownerId),
          ":prefix": "ITEM#",
        },
      }),
    );

    return (result.Items ?? [])
      .map((record) => toItem(record))
      .filter((record): record is ItemRecord => record !== undefined);
  }

  async get(ownerId: string, id: string): Promise<ItemRecord | undefined> {
    const result = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { pk: partitionKey(ownerId), sk: sortKey(id) },
      }),
    );

    return toItem(result.Item);
  }

  async create(ownerId: string, item: ItemRecord): Promise<void> {
    const record: StoredItem = {
      ...item,
      pk: partitionKey(ownerId),
      sk: sortKey(item.id),
    };

    await this.client.send(
      new PutCommand({
        TableName: this.tableName,
        Item: record,
        ConditionExpression: "attribute_not_exists(pk) AND attribute_not_exists(sk)",
      }),
    );
  }

  async delete(ownerId: string, id: string): Promise<boolean> {
    const result = await this.client.send(
      new DeleteCommand({
        TableName: this.tableName,
        Key: { pk: partitionKey(ownerId), sk: sortKey(id) },
        ReturnValues: "ALL_OLD",
      }),
    );

    return result.Attributes !== undefined;
  }
}
