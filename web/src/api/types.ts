/** Matches ItemRecord in the backend's src/model.ts. */
export interface Item {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface HealthStatus {
  status: "ok";
}

export interface ItemsApi {
  health(signal?: AbortSignal): Promise<HealthStatus>;
  listItems(signal?: AbortSignal): Promise<Item[]>;
  createItem(title: string, signal?: AbortSignal): Promise<Item>;
  getItem(id: string, signal?: AbortSignal): Promise<Item>;
  deleteItem(id: string, signal?: AbortSignal): Promise<void>;
}

export function isItem(value: unknown): value is Item {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.title === "string" &&
    typeof v.createdAt === "string" &&
    typeof v.updatedAt === "string"
  );
}
