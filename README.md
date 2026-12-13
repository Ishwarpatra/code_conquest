# AWS Serverless Starter Kit

A forkable TypeScript backend and infrastructure starter for web projects. It includes an API Gateway HTTP API, one Lambda function, a DynamoDB example table, and optional Cognito JWT authentication. Frontend implementation is intentionally out of scope in this repository; see [`docs/frontend-contract.md`](docs/frontend-contract.md) for the integration points.

**Nothing deploys automatically.** Installing dependencies, running tests, and synthesizing the CDK template do not create AWS resources. `cdk bootstrap` and `cdk deploy` are explicit AWS actions and are not run by this starter.

## Prerequisites

- Node.js 20 or newer.
- pnpm 11.25.0 (the version is pinned in `package.json`).
- AWS CDK CLI through the local project dependency.
- For deployment only: an AWS account, a selected Region, AWS credentials, and permission to create the resources in the stack.

The development environment used to prepare this repository has no AWS CLI or AWS credentials. AWS deployment has not been tested and no AWS resources were created.

## Local development and checks

```bash
pnpm install
pnpm test
pnpm typecheck
pnpm cdk:synth
```

The tests exercise the Lambda API handler with an in-memory repository. They do not contact AWS. To run the handler locally against DynamoDB, set `TABLE_NAME` and use local AWS credentials or a local DynamoDB endpoint in a development-only environment; never commit credentials or `.env` files.

## AWS deployment (owner-run only)

1. Review [`docs/free-tier.md`](docs/free-tier.md) and [`docs/frontend-contract.md`](docs/frontend-contract.md).
2. Choose the AWS account and Region. Configure credentials outside the repository, for example with an AWS CLI profile.
3. Inspect the change set locally:

   ```bash
   AWS_PROFILE=your-profile AWS_REGION=your-region pnpm cdk:synth
   AWS_PROFILE=your-profile AWS_REGION=your-region pnpm cdk diff
   ```

4. If the account has not been bootstrapped for CDK in that Region, run `pnpm exec cdk bootstrap aws://ACCOUNT_ID/REGION --profile your-profile`. CDK bootstrap creates deployment-support resources in the account and Region.
5. Deploy only after reviewing the synthesized resources and estimated charges:

   ```bash
   AWS_PROFILE=your-profile AWS_REGION=your-region pnpm cdk:deploy
   ```

The default uses a provisioned DynamoDB table at 1 RCU/1 WCU. For pay-per-request, pass `-c billingMode=on-demand` to the CDK command. To enable Cognito user-pool authentication, pass `-c enableCognitoAuth=true`. Set API CORS origins with `-c corsOrigins=http://localhost:5173,https://your-frontend.example`.

The stack outputs the API URL. When Cognito is enabled, it also outputs the user-pool ID and app-client ID. Feed those values to the separate frontend through its environment configuration; do not place AWS secret access keys in browser code.

## Example API

- `GET /health` — health response.
- `GET /items` — list items for the current owner.
- `POST /items` — create an item with a JSON body such as `{"title":"Example"}`.
- `GET /items/{id}` — read one item.
- `DELETE /items/{id}` — remove one item.

Without Cognito, all callers share the public example partition. Do not store private data in that mode. With Cognito enabled, API Gateway validates JWTs and the Lambda scopes each item to the token's `sub` claim.

## Cleanup

`pnpm cdk:destroy` removes the stack but intentionally retains the DynamoDB table to reduce accidental data loss. Retained resources can continue to incur charges. After confirming that the data can be deleted, remove the retained table in the AWS Console or with the AWS CLI. Review CloudWatch log groups and CDK bootstrap resources too. Never run cleanup commands against an account or Region you have not verified.

See [`architecture.md`](architecture.md) and [`requirements.md`](requirements.md) for design and scope.
