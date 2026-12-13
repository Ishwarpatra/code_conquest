import { InvokeCommand, type LambdaClient } from "@aws-sdk/client-lambda";
import type { Dispatch } from "./ai-tasks";

/**
 * Starts an AI task on the pipeline Lambda without waiting for it
 * (InvocationType "Event"), so the API answers in milliseconds and the web
 * app keeps polling the project, as it does for the analysis.
 */
export function lambdaDispatch(client: LambdaClient, functionName: string): Dispatch {
  return async (task) => {
    const res = await client.send(new InvokeCommand({ FunctionName: functionName, InvocationType: "Event", Payload: Buffer.from(JSON.stringify(task)) }));
    if (res.StatusCode !== 202) throw new Error(`The AI step could not be started (status ${res.StatusCode ?? "unknown"}).`);
  };
}
