import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { HeuristicAnalyzer, type Analyzer } from "./analyzer";
import { BedrockAnalyzer } from "./bedrock";
import { runStep, type StepState } from "./pipeline";
import { S3FileStorage } from "./storage";
import { DynamoAuditStore } from "./store";

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
const analyzer: Analyzer =
  process.env.ANALYZER === "heuristic"
    ? new HeuristicAnalyzer()
    : new BedrockAnalyzer(new BedrockRuntimeClient({}), process.env.BEDROCK_MODEL_ID ?? "global.anthropic.claude-haiku-5-5");

const deps = {
  store: new DynamoAuditStore(
    doc,
    process.env.AUDIT_TABLE_NAME ?? "missing-table",
    process.env.AUDIT_EVENTS_TABLE_NAME ?? "missing-audit-events-table",
    process.env.AUDIT_RETENTION_DAYS ? Number(process.env.AUDIT_RETENTION_DAYS) : undefined,
  ),
  storage: new S3FileStorage(new S3Client({}), process.env.UPLOAD_BUCKET_NAME ?? "missing-bucket"),
  analyzer,
  now: () => new Date().toISOString(),
  newId: () => crypto.randomUUID(),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES) || undefined,
};

/** Step Functions task: { step, state } → next state. */
export async function handler(event: { step: string; state: StepState }): Promise<StepState> {
  return runStep(event.step, event.state, deps);
}
