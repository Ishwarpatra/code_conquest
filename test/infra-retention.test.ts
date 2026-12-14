import * as cdk from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { beforeAll, describe, expect, it } from "vitest";
import { AwsStarterStack, type AwsStarterStackProps } from "../infra/lib/aws-starter-stack";

type Resource = { Properties: Record<string, unknown> };
type StackOverrides = Pick<AwsStarterStackProps, "uploadRetentionDays" | "auditRetentionDays">;

function synth(extra: StackOverrides = {}) {
  const app = new cdk.App();
  const stack = new AwsStarterStack(app, "TestStack", {
    enableCognitoAuth: false,
    billingMode: "provisioned",
    corsOrigins: ["http://localhost:5173"],
    ...extra,
  });
  return Template.fromStack(stack);
}

describe("retention and audit event infrastructure", () => {
  let defaultTemplate: Template;
  let retainedTemplate: Template;
  beforeAll(() => {
    defaultTemplate = synth();
    retainedTemplate = synth({ uploadRetentionDays: 12, auditRetentionDays: 365 });
  }, 120_000);

  it("uses the documented 30-day upload default and leaves audit events without TTL by default", () => {
    defaultTemplate.hasResourceProperties("AWS::S3::Bucket", {
      LifecycleConfiguration: {
        Rules: Match.arrayWith([
          Match.objectLike({ Id: "delete-uploads", ExpirationInDays: 30, Prefix: "uploads/" }),
        ]),
      },
    });
    const tables = defaultTemplate.findResources("AWS::DynamoDB::Table");
    const eventTable = Object.values(tables as Record<string, Resource>).find((table) =>
      table.Properties.BillingMode === "PAY_PER_REQUEST" && table.Properties.GlobalSecondaryIndexes === undefined,
    );
    expect(eventTable).toBeDefined();
    expect(eventTable!.Properties.TimeToLiveSpecification).toBeUndefined();
  });

  it("enables an explicitly configured audit retention period and rejects invalid periods", () => {
    retainedTemplate.hasResourceProperties("AWS::DynamoDB::Table", {
      TimeToLiveSpecification: { AttributeName: "expiresAt", Enabled: true },
    });
    expect(() => synth({ uploadRetentionDays: 0 })).toThrow(/positive whole number/);
    expect(() => synth({ uploadRetentionDays: 1.5 })).toThrow(/positive whole number/);
    expect(() => synth({ auditRetentionDays: -1 })).toThrow(/positive whole number/);
  });

  it("does not grant update or delete permissions on the append-only audit event table", () => {
    const tables = defaultTemplate.findResources("AWS::DynamoDB::Table");
    const eventTableId = Object.keys(tables).find((id) => id.includes("AuditEventsTable"));
    expect(eventTableId).toBeDefined();
    const policies = defaultTemplate.findResources("AWS::IAM::Policy");
    const eventTableStatements = Object.values(policies)
      .flatMap((policy) => {
        const resource = policy as Resource;
        const document = resource.Properties.PolicyDocument as { Statement: Record<string, unknown>[] };
        return document.Statement;
      })
      .filter((statement) => JSON.stringify(statement.Resource).includes(eventTableId!));
    const grantedActions = eventTableStatements.flatMap((statement) =>
      Array.isArray(statement.Action) ? statement.Action : [statement.Action],
    );
    expect(grantedActions).toContain("dynamodb:PutItem");
    expect(grantedActions).toContain("dynamodb:Query");
    expect(grantedActions).toContain("dynamodb:TransactWriteItems");
    expect(grantedActions).not.toContain("dynamodb:UpdateItem");
    expect(grantedActions).not.toContain("dynamodb:DeleteItem");
  });
});
