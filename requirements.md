# Requirements

## Goal

codeconquest: a platform that checks AI projects for feasibility, business value, real-world validity, privacy, ethics and legal compliance before they go live, by reviewing the actual project files, questioning the team, giving fixes first, and recording who decided what and why. Built on a forkable, AWS-ready TypeScript serverless starter.

## In scope

- AWS CDK infrastructure in TypeScript: API Gateway HTTP API, Lambda, DynamoDB, S3, Step Functions, EventBridge, Bedrock, optional Cognito.
- Upload of `.zip`, `.tar.gz`, `.ipynb` and source files with safe, read-only extraction.
- Secret and personal-data masking before model calls.
- AI Insights (with a short "help me fix this" suggestion per finding), an animated robot AI Judge that approves or rejects, and an AI Council that discusses, questions the team, debates and agrees a score out of 100. All use validated structured output, with a heuristic fallback.
- The AI replaces the former human Stage 1, 2 and 3 review. Reviewers keep read-only access and can add or dismiss findings with a reason. Every AI verdict, council phase and score is recorded in the audit log.
- The council is sized by rule: a small clean project needs none, a large or risky one gets a full council of up to 12 specialists.
- Roles: project team, reviewers, admin. Demo role picker, and Cognito sign-in with an `admin` group.
- Audit log, report, and a stated deletion rule for uploads.
- React + TypeScript + Vite frontend; local development without AWS; automated tests.
- AWS deployment remains an explicit owner-run action.

## Out of scope (future)

- GitHub import, custom checklists per industry, monitoring after approval, notifications.
- Certifying legal compliance: the platform supports checks and records decisions; people decide.

## Defaults and constraints

- Starter items table: provisioned 1 RCU / 1 WCU. Audit table: on-demand.
- Default model `global.anthropic.claude-haiku-5-5`, overridable with `-c bedrockModelId`.
- Uploads up to 20 MB; uploaded files deleted after 30 days.
- No Aurora, RDS, EC2, ECS or NAT gateway.
