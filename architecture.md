# Architecture and design

## Product boundary

This repository is the AWS backend and infrastructure starter for a reusable project template. The frontend is intentionally not implemented here because it is being built in parallel. This project will define the API contract, expose deployment outputs, and provide local backend tests so a separate frontend can connect later.

## Runtime architecture

```mermaid
flowchart LR
    WEB[Separate frontend] -->|HTTPS JSON| API[API Gateway HTTP API]
    API --> L[Lambda: TypeScript handler]
    L --> D[(DynamoDB table)]
    C[Cognito User Pool, optional] -. JWT authorizer .-> API
    CDK[AWS CDK] -. provisions only when user runs deploy .-> API
    CDK -. provisions only when user runs deploy .-> L
    CDK -. provisions only when user runs deploy .-> D
```

The API is a small HTTP API backed by one Lambda function. The example routes are `GET /health`, `GET /items`, `POST /items`, `GET /items/{id}`, and `DELETE /items/{id}`. The item model is illustrative and can be replaced with the future application's domain model.

The DynamoDB table uses a partition key `pk` and sort key `sk`. Records are scoped by user when Cognito is enabled (`pk = USER#<sub>`); without Cognito, the example uses a shared `USER#public` partition. The unauthenticated mode is for local experimentation and public demos, not private or production data.

## Cost and safety defaults

- DynamoDB defaults to provisioned billing at 1 read capacity unit and 1 write capacity unit. This stays small and uses a portion of the published free allowance, but requests beyond capacity can be throttled. The account-level Always Free allowance is limited and shared with other tables.
- Pass `-c billingMode=on-demand` to use pay-per-request instead. This is easier for unpredictable traffic, but it is not assumed to be covered by the same free allowance.
- Lambda uses 128 MB, a 10-second timeout, and a reserved concurrency limit of 5. CloudWatch logs are retained for one week.
- API Gateway HTTP API routes are throttled at a low default rate to limit accidental request storms. Confirm or change limits before production.
- Cognito is disabled unless the CDK context flag `enableCognitoAuth=true` is supplied.
- The DynamoDB table is retained if the CDK stack is destroyed. Remove the table manually when you are certain its data can be deleted; otherwise its storage can continue to incur charges.
- Infrastructure is never deployed automatically. `cdk synth` and tests are local operations; `cdk deploy` is an explicit command run by the repository owner.

## Repository structure

- `src/handler.ts`: HTTP API route handling and request validation.
- `src/repository.ts`: DynamoDB persistence adapter and data interface.
- `infra/bin/aws-starter.ts`: CDK application entry point.
- `infra/lib/aws-starter-stack.ts`: API Gateway, Lambda, DynamoDB, and optional Cognito resources.
- `test/handler.test.ts`: API behavior tests using an in-memory repository.
- `docs/frontend-contract.md`: API, CORS, and auth integration notes for the parallel frontend.
- `docs/free-tier.md`: current AWS plan and allowance cautions.

## Design direction

The approved design direction is **Cloud Field Guide**: calm, legible, and dependable, using forest-green accents and generous spacing. Since the user asked to leave frontend work to a parallel build, this repository will not add frontend pages or visual components. The direction is retained for documentation and future frontend integration.
