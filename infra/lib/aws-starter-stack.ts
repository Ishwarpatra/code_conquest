import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { HttpUserPoolAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as nodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import * as events from "aws-cdk-lib/aws-events";
import * as targets from "aws-cdk-lib/aws-events-targets";
import * as iam from "aws-cdk-lib/aws-iam";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as sfn from "aws-cdk-lib/aws-stepfunctions";
import * as tasks from "aws-cdk-lib/aws-stepfunctions-tasks";

export interface AwsStarterStackProps extends cdk.StackProps {
  enableCognitoAuth: boolean;
  billingMode: "provisioned" | "on-demand";
  corsOrigins: string[];
  /** "bedrock" (default) or "heuristic" (rule-based, no model calls). */
  analyzer?: "bedrock" | "heuristic";
  /** Bedrock model or inference profile ID used for AI Insights and the AI Judge. */
  bedrockModelId?: string;
  /** Uploaded files and working data are deleted after this many days. */
  uploadRetentionDays?: number;
  /** Audit events are retained indefinitely when this is omitted. */
  auditRetentionDays?: number;
  maxUploadMb?: number;
}

export class AwsStarterStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: AwsStarterStackProps) {
    super(scope, id, props);

    const table = new dynamodb.Table(this, "ItemsTable", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billingMode: props.billingMode === "on-demand"
        ? dynamodb.BillingMode.PAY_PER_REQUEST
        : dynamodb.BillingMode.PROVISIONED,
      ...(props.billingMode === "provisioned" ? { readCapacity: 1, writeCapacity: 1 } : {}),
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const analyzer = props.analyzer ?? "bedrock";
    const bedrockModelId = props.bedrockModelId ?? "global.anthropic.claude-haiku-5-5";
    const retentionDays = props.uploadRetentionDays ?? 30;
    if (!Number.isInteger(retentionDays) || retentionDays <= 0) {
      throw new Error("uploadRetentionDays must be a positive whole number.");
    }
    if (props.auditRetentionDays !== undefined && (!Number.isInteger(props.auditRetentionDays) || props.auditRetentionDays <= 0)) {
      throw new Error("auditRetentionDays must be a positive whole number when provided.");
    }
    const maxUploadBytes = (props.maxUploadMb ?? 20) * 1024 * 1024;

    // ---- codeconquest audit platform ----
    // On-demand billing: project items (findings and reviews) are
    // several KB each, which 1 provisioned WCU would throttle.
    const auditTable = new dynamodb.Table(this, "AuditTable", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.DEFAULT,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    auditTable.addGlobalSecondaryIndex({
      indexName: "gsi1",
      partitionKey: { name: "gsi1pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "gsi1sk", type: dynamodb.AttributeType.STRING },
    });

    const auditEventsTable = new dynamodb.Table(this, "AuditEventsTable", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.DEFAULT,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      ...(props.auditRetentionDays ? { timeToLiveAttribute: "expiresAt" } : {}),
    });

    const uploadBucket = new s3.Bucket(this, "UploadBucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      eventBridgeEnabled: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      cors: [
        {
          allowedOrigins: props.corsOrigins,
          allowedMethods: [s3.HttpMethods.POST],
          allowedHeaders: ["*"],
          maxAge: 3600,
        },
      ],
      lifecycleRules: [
        // The stated deletion rule: uploads and derived data are removed after the retention period.
        { id: "delete-uploads", prefix: "uploads/", expiration: cdk.Duration.days(retentionDays) },
        { id: "delete-work", prefix: "work/", expiration: cdk.Duration.days(retentionDays) },
        { id: "delete-cache", prefix: "cache/", expiration: cdk.Duration.days(retentionDays) },
        { id: "abort-incomplete", abortIncompleteMultipartUploadAfter: cdk.Duration.days(1) },
      ],
    });

    const pipelineFn = new nodejs.NodejsFunction(this, "AnalysisPipelineFn", {
      entry: path.join(__dirname, "../../src/audit/pipeline-handler.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_22_X,
      memorySize: 1024,
      timeout: cdk.Duration.minutes(10),
      reservedConcurrentExecutions: 3,
      environment: {
        AUDIT_TABLE_NAME: auditTable.tableName,
        AUDIT_EVENTS_TABLE_NAME: auditEventsTable.tableName,
        ...(props.auditRetentionDays ? { AUDIT_RETENTION_DAYS: String(props.auditRetentionDays) } : {}),
        UPLOAD_BUCKET_NAME: uploadBucket.bucketName,
        ANALYZER: analyzer,
        BEDROCK_MODEL_ID: bedrockModelId,
        MAX_UPLOAD_BYTES: String(maxUploadBytes),
      },
      logRetention: logs.RetentionDays.ONE_WEEK,
      bundling: { externalModules: [], minify: true, sourceMap: true },
    });
    auditTable.grantReadWriteData(pipelineFn);
    auditEventsTable.grant(pipelineFn, "dynamodb:PutItem", "dynamodb:TransactWriteItems");
    uploadBucket.grantReadWrite(pipelineFn);
    if (analyzer === "bedrock") {
      pipelineFn.addToRolePolicy(
        new iam.PolicyStatement({
          actions: ["bedrock:InvokeModel"],
          resources: [
            "arn:aws:bedrock:*::foundation-model/*",
            `arn:aws:bedrock:*:${this.account}:inference-profile/*`,
            "arn:aws:bedrock:::foundation-model/*",
          ],
        }),
      );
    }

    // extract → scan → analyse → judge, each retried; any failure marks the project for attention.
    const step = (name: string, label: string) =>
      new tasks.LambdaInvoke(this, label, {
        lambdaFunction: pipelineFn,
        payload: sfn.TaskInput.fromObject({ step: name, "state.$": "$" }),
        payloadResponseOnly: true,
        retryOnServiceExceptions: true,
      });
    const markFailed = new tasks.LambdaInvoke(this, "Mark for attention", {
      lambdaFunction: pipelineFn,
      payload: sfn.TaskInput.fromObject({ step: "fail", "state.$": "$" }),
      payloadResponseOnly: true,
    }).next(new sfn.Fail(this, "Analysis failed"));
    const steps = [
      step("start", "Start"),
      step("extract", "Extract files"),
      step("scan", "Mask secrets and personal data"),
      step("analyse", "AI Insights"),
      step("judge", "AI Judge"),
    ];
    for (const s of steps) {
      s.addRetry({ errors: ["States.ALL"], interval: cdk.Duration.seconds(5), maxAttempts: 2, backoffRate: 2 });
      s.addCatch(markFailed, { resultPath: "$.error" });
    }
    const definition = steps.slice(1).reduce<sfn.IChainable>((chain, s) => (chain as sfn.INextable & sfn.IChainable).next(s) as sfn.IChainable, steps[0]!);
    const stateMachine = new sfn.StateMachine(this, "AnalysisPipeline", {
      definitionBody: sfn.DefinitionBody.fromChainable(definition),
      timeout: cdk.Duration.minutes(30),
      logs: {
        destination: new logs.LogGroup(this, "PipelineLogs", { retention: logs.RetentionDays.ONE_WEEK, removalPolicy: cdk.RemovalPolicy.DESTROY }),
        level: sfn.LogLevel.ERROR,
      },
    });

    // An upload landing in S3 starts the pipeline.
    new events.Rule(this, "UploadCreatedRule", {
      eventPattern: {
        source: ["aws.s3"],
        detailType: ["Object Created"],
        detail: { bucket: { name: [uploadBucket.bucketName] }, object: { key: [{ prefix: "uploads/" }] } },
      },
      targets: [
        new targets.SfnStateMachine(stateMachine, {
          input: events.RuleTargetInput.fromObject({
            key: events.EventField.fromPath("$.detail.object.key"),
            size: events.EventField.fromPath("$.detail.object.size"),
          }),
        }),
      ],
    });

    const handler = new nodejs.NodejsFunction(this, "ItemsHandler", {
      entry: path.join(__dirname, "../../src/handler.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_22_X,
      memorySize: 128,
      timeout: cdk.Duration.seconds(10),
      reservedConcurrentExecutions: 5,
      environment: {
        TABLE_NAME: table.tableName,
        AUDIT_TABLE_NAME: auditTable.tableName,
        AUDIT_EVENTS_TABLE_NAME: auditEventsTable.tableName,
        ...(props.auditRetentionDays ? { AUDIT_RETENTION_DAYS: String(props.auditRetentionDays) } : {}),
        UPLOAD_BUCKET_NAME: uploadBucket.bucketName,
        AUTH_MODE: props.enableCognitoAuth ? "cognito" : "demo",
        MAX_UPLOAD_BYTES: String(maxUploadBytes),
      },
      logRetention: logs.RetentionDays.ONE_WEEK,
      bundling: {
        externalModules: [],
        minify: true,
        sourceMap: true,
      },
    });
    table.grantReadWriteData(handler);
    auditTable.grantReadWriteData(handler);
    auditEventsTable.grant(handler, "dynamodb:PutItem", "dynamodb:Query", "dynamodb:TransactWriteItems");
    // Needed to sign upload links; the links only allow the exact key and size limit.
    uploadBucket.grantPut(handler, "uploads/*");

    let authorizer: apigwv2.IHttpRouteAuthorizer | undefined;
    let userPool: cognito.UserPool | undefined;
    let userPoolClient: cognito.UserPoolClient | undefined;

    if (props.enableCognitoAuth) {
      userPool = new cognito.UserPool(this, "UserPool", {
        selfSignUpEnabled: true,
        signInAliases: { email: true },
        autoVerify: { email: true },
        passwordPolicy: {
          minLength: 8,
          requireDigits: true,
          requireLowercase: true,
          requireUppercase: true,
          requireSymbols: false,
        },
        removalPolicy: cdk.RemovalPolicy.RETAIN,
      });
      // Members of this group are admins in the audit platform. Add the first
      // admin with: aws cognito-idp admin-add-user-to-group --group-name admin ...
      new cognito.CfnUserPoolGroup(this, "AdminGroup", {
        userPoolId: userPool.userPoolId,
        groupName: "admin",
        description: "codeconquest platform admins",
      });
      userPoolClient = userPool.addClient("WebClient", {
        generateSecret: false,
        authFlows: { userSrp: true },
        preventUserExistenceErrors: true,
      });
      authorizer = new HttpUserPoolAuthorizer("CognitoJwtAuthorizer", userPool, {
        userPoolClients: [userPoolClient],
      });
    }

    const api = new apigwv2.HttpApi(this, "HttpApi", {
      apiName: "aws-serverless-starter-api",
      description: "Example HTTP API for a reusable AWS starter project",
      corsPreflight: {
        allowOrigins: props.corsOrigins,
        allowMethods: [
          apigwv2.CorsHttpMethod.GET,
          apigwv2.CorsHttpMethod.POST,
          apigwv2.CorsHttpMethod.PUT,
          apigwv2.CorsHttpMethod.PATCH,
          apigwv2.CorsHttpMethod.DELETE,
          apigwv2.CorsHttpMethod.OPTIONS,
        ],
        allowHeaders: ["Authorization", "Content-Type", "X-Demo-User"],
        maxAge: cdk.Duration.hours(1),
      },
    });
    const integration = new HttpLambdaIntegration("ItemsHandlerIntegration", handler);

    for (const route of [
      { path: "/health", methods: [apigwv2.HttpMethod.GET] },
      { path: "/items", methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST] },
      { path: "/items/{id}", methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.DELETE] },
      { path: "/me", methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.PUT] },
      { path: "/users", methods: [apigwv2.HttpMethod.GET] },
      { path: "/users/{id}", methods: [apigwv2.HttpMethod.PUT] },
      { path: "/projects", methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST] },
      { path: "/projects/{id}", methods: [apigwv2.HttpMethod.GET] },
      { path: "/projects/{id}/versions", methods: [apigwv2.HttpMethod.POST] },
      { path: "/projects/{id}/answers", methods: [apigwv2.HttpMethod.POST] },
      { path: "/projects/{id}/reviews", methods: [apigwv2.HttpMethod.POST] },
      { path: "/projects/{id}/findings", methods: [apigwv2.HttpMethod.POST] },
      { path: "/projects/{id}/findings/{findingId}", methods: [apigwv2.HttpMethod.PATCH] },
      { path: "/projects/{id}/assignments", methods: [apigwv2.HttpMethod.PUT] },
      { path: "/projects/{id}/report", methods: [apigwv2.HttpMethod.GET] },
    ]) {
      api.addRoutes({ ...route, integration, ...(authorizer ? { authorizer } : {}) });
    }
    // Public, non-sensitive settings (auth mode, limits, scoring criteria).
    api.addRoutes({ path: "/config", methods: [apigwv2.HttpMethod.GET], integration });

    new cdk.CfnOutput(this, "ApiUrl", {
      value: api.apiEndpoint,
      description: "Set this as the separate frontend's API base URL.",
    });
    new cdk.CfnOutput(this, "ItemsTableName", { value: table.tableName });
    new cdk.CfnOutput(this, "AuditTableName", { value: auditTable.tableName });
    new cdk.CfnOutput(this, "AuditEventsTableName", { value: auditEventsTable.tableName });
    new cdk.CfnOutput(this, "UploadBucketName", { value: uploadBucket.bucketName });
    new cdk.CfnOutput(this, "AnalysisStateMachineArn", { value: stateMachine.stateMachineArn });
    new cdk.CfnOutput(this, "Analyzer", { value: analyzer === "bedrock" ? `bedrock:${bedrockModelId}` : "heuristic" });
    new cdk.CfnOutput(this, "CognitoAuthEnabled", {
      value: props.enableCognitoAuth ? "true" : "false",
    });
    if (userPool && userPoolClient) {
      new cdk.CfnOutput(this, "CognitoUserPoolId", { value: userPool.userPoolId });
      new cdk.CfnOutput(this, "CognitoAppClientId", { value: userPoolClient.userPoolClientId });
    }
  }
}
