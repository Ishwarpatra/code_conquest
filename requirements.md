# Requirements

## Goal

Provide a forkable, AWS-ready TypeScript starter repository for web projects across different domains.

## Required in this repository

- AWS CDK infrastructure using TypeScript.
- AWS Lambda HTTP API handler and API Gateway HTTP API.
- DynamoDB with conservative, cost-aware defaults and documented trade-offs.
- Optional Cognito authentication, with instructions for enabling and connecting it.
- Local development and tests that do not require deploying AWS resources.
- Clear configuration, environment, API, deployment, and cleanup documentation.
- AWS deployment must be an explicit user-run action. Do not create AWS resources automatically.

## Explicitly out of scope for this work

- Implementing the frontend; the user said that frontend work is being built in parallel.
- Creating AWS accounts, configuring credentials, running `cdk bootstrap`, or deploying stacks.
- Choosing a specific project domain or data model beyond a replaceable `items` example.

## Defaults and constraints

- TypeScript and Node.js for Lambda and infrastructure.
- DynamoDB provisioned mode at 1 RCU and 1 WCU by default; document on-demand as a trade-off for variable demand.
- Cognito disabled by default and enabled only by an explicit CDK context flag.
- No Aurora, RDS, EC2, ECS, NAT gateway, or optional AI services in the starter baseline.
- API outputs and an integration contract must be ready for the separate frontend.
- The accepted visual direction is Cloud Field Guide, but no user-facing frontend is part of this implementation.
