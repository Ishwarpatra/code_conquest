import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import * as budgets from "aws-cdk-lib/aws-budgets";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { HttpUserPoolAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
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
  /** Bedrock model or inference profile ID used for AI Insights, the AI Judge, the AI Council and fix suggestions. */
  bedrockModelId?: string;
  /** Uploaded files and working data are deleted after this many days. */
  uploadRetentionDays?: number;
  maxUploadMb?: number;
  /**
   * Host the React app on a private S3 bucket behind CloudFront (default true).
   * The CloudFront address is added to the API and upload-bucket CORS allowlists automatically.
   */
  enableWebHosting?: boolean;
  /** API-wide request limit per second, and the short burst allowed above it (default 20 and 40). */
  apiRateLimit?: number;
  apiBurstLimit?: number;
  /**
   * Reserve Lambda concurrency (5 for the API, 3 for the pipeline) so one function cannot starve the other.
   * Off by default: new AWS accounts often start with a total limit of 10, and Lambda requires 10 to stay
   * unreserved, so reserving anything fails the deploy. Turn on once the account limit has been raised.
   */
  reserveConcurrency?: boolean;
  /** With budgetEmail, creates a monthly cost budget that emails at 80% actual and 100% forecast. */
  monthlyBudgetUsd?: number;
  budgetEmail?: string;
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

    // ---- Frontend hosting: private S3 bucket served only through CloudFront ----
    // Static files are public by design (they are the web app), but the bucket itself stays
    // private: CloudFront reaches it with an origin access control, and HTTP is redirected to HTTPS.
    let webBucket: s3.Bucket | undefined;
    let webDistribution: cloudfront.Distribution | undefined;
    if (props.enableWebHosting !== false) {
      webBucket = new s3.Bucket(this, "WebBucket", {
        blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
        encryption: s3.BucketEncryption.S3_MANAGED,
        enforceSSL: true,
        // Rebuilt from web/dist at any time, so it is safe to remove with the stack.
        removalPolicy: cdk.RemovalPolicy.DESTROY,
        autoDeleteObjects: true,
      });
      webDistribution = new cloudfront.Distribution(this, "WebDistribution", {
        comment: "codeconquest web app",
        defaultRootObject: "index.html",
        // Cheapest price class (North America and Europe edges); fine for a demo and keeps cost low.
        priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
        minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
        defaultBehavior: {
          origin: origins.S3BucketOrigin.withOriginAccessControl(webBucket),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
          compress: true,
          responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
        },
        // With a private origin S3 answers 403 for a missing key; show the app instead of an XML error.
        errorResponses: [
          { httpStatus: 403, responseHttpStatus: 200, responsePagePath: "/index.html", ttl: cdk.Duration.seconds(10) },
          { httpStatus: 404, responseHttpStatus: 200, responsePagePath: "/index.html", ttl: cdk.Duration.seconds(10) },
        ],
      });
    }
    // The site's own address is always allowed to call the API and upload to the bucket.
    const corsOrigins = webDistribution
      ? [...new Set([...props.corsOrigins, `https://${webDistribution.distributionDomainName}`])]
      : props.corsOrigins;

    const analyzer = props.analyzer ?? "bedrock";
    const bedrockModelId = props.bedrockModelId ?? "global.anthropic.claude-haiku-5-5";
    const retentionDays = props.uploadRetentionDays ?? 30;
    const maxUploadBytes = (props.maxUploadMb ?? 20) * 1024 * 1024;

    // ---- codeconquest audit platform ----
    // On-demand billing: project items (findings, reviews, audit log) are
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

    // Small table for usage counters: a Redis-style "count this in the last minute/day" store.
    // Items live for one window plus an hour (TTL), so the table stays tiny and is safe to delete.
    // DynamoDB is used instead of ElastiCache: no VPC or always-on node to pay for, and it is an
    // allowed database for this event.
    const limitsTable = new dynamodb.Table(this, "LimitsTable", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: "expiresAt",
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const uploadBucket = new s3.Bucket(this, "UploadBucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      eventBridgeEnabled: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      cors: [
        {
          allowedOrigins: corsOrigins,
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
      ...(props.reserveConcurrency ? { reservedConcurrentExecutions: 3 } : {}),
      environment: {
        AUDIT_TABLE_NAME: auditTable.tableName,
        UPLOAD_BUCKET_NAME: uploadBucket.bucketName,
        ANALYZER: analyzer,
        BEDROCK_MODEL_ID: bedrockModelId,
        MAX_UPLOAD_BYTES: String(maxUploadBytes),
      },
      logRetention: logs.RetentionDays.ONE_WEEK,
      bundling: { externalModules: [], minify: true, sourceMap: true },
    });
    auditTable.grantReadWriteData(pipelineFn);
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
    // The same function also runs the later AI steps (verdict, council phases, fix suggestions), invoked directly by the API.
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
      ...(props.reserveConcurrency ? { reservedConcurrentExecutions: 5 } : {}),
      environment: {
        TABLE_NAME: table.tableName,
        AUDIT_TABLE_NAME: auditTable.tableName,
        LIMITS_TABLE_NAME: limitsTable.tableName,
        UPLOAD_BUCKET_NAME: uploadBucket.bucketName,
        AUTH_MODE: props.enableCognitoAuth ? "cognito" : "demo",
        MAX_UPLOAD_BYTES: String(maxUploadBytes),
        // The API starts the judge's verdict, the council phases and fix suggestions here, without waiting.
        PIPELINE_FUNCTION_NAME: pipelineFn.functionName,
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
    limitsTable.grantReadWriteData(handler);
    pipelineFn.grantInvoke(handler);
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
        allowOrigins: corsOrigins,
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

    // ---- Request limits (API Gateway) ----
    // Applies to the whole API, before Lambda runs, so a flood costs nothing. Routes that start AI
    // analysis or are open to anyone get tighter limits. Per-user limits live in src/audit/limits.ts.
    const rate = props.apiRateLimit ?? 20;
    const burst = props.apiBurstLimit ?? 40;
    const stage = (api.defaultStage as apigwv2.HttpStage).node.defaultChild as apigwv2.CfnStage;
    stage.defaultRouteSettings = { throttlingRateLimit: rate, throttlingBurstLimit: burst };
    // routeSettings is passed to CloudFormation untouched, so its property names must be PascalCase here.
    stage.routeSettings = {
      "POST /projects": { ThrottlingRateLimit: 1, ThrottlingBurstLimit: 3 },
      "POST /projects/{id}/versions": { ThrottlingRateLimit: 1, ThrottlingBurstLimit: 3 },
      "GET /public/evidence/{token}": { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 10 },
    };

    const createdRoutes: apigwv2.HttpRoute[] = [];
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
      { path: "/projects/{id}/advance", methods: [apigwv2.HttpMethod.POST] },
      { path: "/projects/{id}/retry", methods: [apigwv2.HttpMethod.POST] },
      { path: "/projects/{id}/council/answers", methods: [apigwv2.HttpMethod.POST] },
      { path: "/projects/{id}/findings", methods: [apigwv2.HttpMethod.POST] },
      { path: "/projects/{id}/findings/{findingId}", methods: [apigwv2.HttpMethod.PATCH] },
      { path: "/projects/{id}/share", methods: [apigwv2.HttpMethod.PUT, apigwv2.HttpMethod.DELETE] },
      { path: "/projects/{id}/findings/{findingId}/suggest", methods: [apigwv2.HttpMethod.POST] },
      { path: "/projects/{id}/human-review", methods: [apigwv2.HttpMethod.POST] },
      { path: "/projects/{id}/report", methods: [apigwv2.HttpMethod.GET] },
    ]) {
      createdRoutes.push(...api.addRoutes({ ...route, integration, ...(authorizer ? { authorizer } : {}) }));
    }
    // Public, non-sensitive settings (auth mode, limits, scoring criteria).
    createdRoutes.push(...api.addRoutes({ path: "/config", methods: [apigwv2.HttpMethod.GET], integration }));
    // A student's opt-in evidence page, opened by a recruiter with no account. Deliberately has no
    // authorizer: the unguessable token in the path is the credential, and the handler returns only
    // an allow-listed, masked summary (see src/audit/evidence.ts).
    createdRoutes.push(...api.addRoutes({ path: "/public/evidence/{token}", methods: [apigwv2.HttpMethod.GET], integration }));
    // The stage's per-route throttles name routes, and CloudFormation rejects a stage that names a route
    // which does not exist yet ("Unable to find Route by key"), so the stage must wait for every route.
    for (const route of createdRoutes) stage.addDependency(route.node.defaultChild as cdk.CfnResource);

    if (props.monthlyBudgetUsd && props.budgetEmail) {
      const alert = (type: "ACTUAL" | "FORECASTED", threshold: number) => ({
        notification: { notificationType: type, comparisonOperator: "GREATER_THAN", threshold, thresholdType: "PERCENTAGE" },
        subscribers: [{ subscriptionType: "EMAIL", address: props.budgetEmail! }],
      });
      new budgets.CfnBudget(this, "MonthlyBudget", {
        budget: {
          budgetType: "COST",
          timeUnit: "MONTHLY",
          budgetLimit: { amount: props.monthlyBudgetUsd, unit: "USD" },
        },
        notificationsWithSubscribers: [alert("ACTUAL", 80), alert("FORECASTED", 100)],
      });
    }

    new cdk.CfnOutput(this, "ApiUrl", {
      value: api.apiEndpoint,
      description: "Set this as the separate frontend's API base URL.",
    });
    if (webBucket && webDistribution) {
      new cdk.CfnOutput(this, "WebUrl", {
        value: `https://${webDistribution.distributionDomainName}`,
        description: "The deployed web app. Upload web/dist to WebBucketName, then open this address.",
      });
      new cdk.CfnOutput(this, "WebBucketName", { value: webBucket.bucketName });
      new cdk.CfnOutput(this, "WebDistributionId", { value: webDistribution.distributionId });
    }
    new cdk.CfnOutput(this, "ItemsTableName", { value: table.tableName });
    new cdk.CfnOutput(this, "AuditTableName", { value: auditTable.tableName });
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
