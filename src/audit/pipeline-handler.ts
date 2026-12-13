import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { runAiTask } from "./ai-tasks";
import { HeuristicAnalyzer, type Analyzer } from "./analyzer";
import { BedrockAnalyzer } from "./bedrock";
import type { AiTask } from "./model";
import { runStep, type StepState } from "./pipeline";
import { S3FileStorage } from "./storage";
import { DynamoAuditStore } from "./store";

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
const analyzer: Analyzer =
  process.env.ANALYZER === "heuristic"
    ? new HeuristicAnalyzer()
    : new BedrockAnalyzer(new BedrockRuntimeClient({}), process.env.BEDROCK_MODEL_ID ?? "global.anthropic.claude-haiku-5-5");

const deps = {
  store: new DynamoAuditStore(doc, process.env.AUDIT_TABLE_NAME ?? "missing-table"),
  storage: new S3FileStorage(new S3Client({}), process.env.UPLOAD_BUCKET_NAME ?? "missing-bucket"),
  analyzer,
  now: () => new Date().toISOString(),
  newId: () => crypto.randomUUID(),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES) || undefined,
};

/**
 * Two kinds of event:
 * - Step Functions task: { step, state } → next state (the analysis pipeline).
 * - Background AI task from the API: { task, projectId, version, ... } (verdict, council, fix suggestion).
 *   Failures are recorded on the project, so this never throws and Lambda never retries a paid model call.
 */
export async function handler(event: { step: string; state: StepState } | AiTask): Promise<StepState | undefined> {
  if ("task" in event) {
    await runAiTask(event, deps);
    return undefined;
  }
  return runStep(event.step, event.state, deps);
}
