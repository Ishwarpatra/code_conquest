import * as cdk from "aws-cdk-lib";
import { AwsStarterStack } from "../lib/aws-starter-stack";

const app = new cdk.App();
const authContext = app.node.tryGetContext("enableCognitoAuth");
const billingContext = app.node.tryGetContext("billingMode");
const corsContext = app.node.tryGetContext("corsOrigins");

const enableCognitoAuth = authContext === true || authContext === "true";
const billingMode = billingContext === "on-demand" ? "on-demand" : "provisioned";
const corsOrigins = typeof corsContext === "string"
  ? corsContext.split(",").map((origin: string) => origin.trim()).filter(Boolean)
  : ["http://localhost:5173"];

const account = process.env.CDK_DEFAULT_ACCOUNT;
const region = process.env.CDK_DEFAULT_REGION;

new AwsStarterStack(app, "AwsServerlessStarterStack", {
  env: account && region ? { account, region } : undefined,
  enableCognitoAuth,
  billingMode,
  corsOrigins,
});

app.synth();
