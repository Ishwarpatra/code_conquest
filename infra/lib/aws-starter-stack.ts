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

export interface AwsStarterStackProps extends cdk.StackProps {
  enableCognitoAuth: boolean;
  billingMode: "provisioned" | "on-demand";
  corsOrigins: string[];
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

    const handler = new nodejs.NodejsFunction(this, "ItemsHandler", {
      entry: path.join(__dirname, "../../src/handler.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_22_X,
      memorySize: 128,
      timeout: cdk.Duration.seconds(10),
      reservedConcurrentExecutions: 5,
      environment: { TABLE_NAME: table.tableName },
      logRetention: logs.RetentionDays.ONE_WEEK,
      bundling: {
        externalModules: [],
        minify: true,
        sourceMap: true,
      },
    });
    table.grantReadWriteData(handler);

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
          apigwv2.CorsHttpMethod.DELETE,
          apigwv2.CorsHttpMethod.OPTIONS,
        ],
        allowHeaders: ["Authorization", "Content-Type"],
        maxAge: cdk.Duration.hours(1),
      },
    });
    const integration = new HttpLambdaIntegration("ItemsHandlerIntegration", handler);

    for (const route of [
      { path: "/health", methods: [apigwv2.HttpMethod.GET] },
      { path: "/items", methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST] },
      { path: "/items/{id}", methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.DELETE] },
    ]) {
      api.addRoutes({ ...route, integration, ...(authorizer ? { authorizer } : {}) });
    }

    new cdk.CfnOutput(this, "ApiUrl", {
      value: api.apiEndpoint,
      description: "Set this as the separate frontend's API base URL.",
    });
    new cdk.CfnOutput(this, "ItemsTableName", { value: table.tableName });
    new cdk.CfnOutput(this, "CognitoAuthEnabled", {
      value: props.enableCognitoAuth ? "true" : "false",
    });
    if (userPool && userPoolClient) {
      new cdk.CfnOutput(this, "CognitoUserPoolId", { value: userPool.userPoolId });
      new cdk.CfnOutput(this, "CognitoAppClientId", { value: userPoolClient.userPoolClientId });
    }
  }
}
