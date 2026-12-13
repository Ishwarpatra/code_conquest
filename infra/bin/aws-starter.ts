import * as cdk from "aws-cdk-lib";
import { AwsStarterStack } from "../lib/aws-starter-stack";

const app = new cdk.App();
const authContext = app.node.tryGetContext("enableCognitoAuth");
const billingContext = app.node.tryGetContext("billingMode");
const corsContext = app.node.tryGetContext("corsOrigins");

// Deployed stacks default to authenticated access; demo impersonation requires an explicit opt-out.
const enableCognitoAuth = authContext !== false && authContext !== "false";
const billingMode = billingContext === "on-demand" ? "on-demand" : "provisioned";
const corsOrigins = typeof corsContext === "string"
  ? corsContext.split(",").map((origin: string) => origin.trim()).filter(Boolean)
  : ["http://localhost:5173"];

const analyzerContext = app.node.tryGetContext("analyzer");
const analyzer = analyzerContext === "heuristic" ? "heuristic" : "bedrock";
const bedrockModelId = app.node.tryGetContext("bedrockModelId") as string | undefined;
const uploadRetentionDays = Number(app.node.tryGetContext("uploadRetentionDays") ?? 30);
const maxUploadMb = Number(app.node.tryGetContext("maxUploadMb") ?? 20);

const webHostingContext = app.node.tryGetContext("enableWebHosting");
const enableWebHosting = webHostingContext !== false && webHostingContext !== "false";

const numberContext = (name: string) => {
  const v = Number(app.node.tryGetContext(name));
  return Number.isFinite(v) && v > 0 ? v : undefined;
};
const reserveContext = app.node.tryGetContext("reserveConcurrency");
const budgetEmail = app.node.tryGetContext("budgetEmail") as string | undefined;

const account = process.env.CDK_DEFAULT_ACCOUNT;
const region = process.env.CDK_DEFAULT_REGION;

new AwsStarterStack(app, "AwsServerlessStarterStack", {
  env: account && region ? { account, region } : undefined,
  enableCognitoAuth,
  billingMode,
  corsOrigins,
  analyzer,
  bedrockModelId,
  uploadRetentionDays,
  maxUploadMb,
  enableWebHosting,
  apiRateLimit: numberContext("apiRateLimit"),
  apiBurstLimit: numberContext("apiBurstLimit"),
  reserveConcurrency: reserveContext === true || reserveContext === "true",
  monthlyBudgetUsd: numberContext("monthlyBudgetUsd"),
  budgetEmail,
});

app.synth();
