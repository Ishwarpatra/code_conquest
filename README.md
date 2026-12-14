# codeconquest

**AI project audit and approval platform.** Teams upload an AI project; Amazon Bedrock analyses the actual files; an AI Judge questions where the team's claims and the code disagree; then human reviewers take it through three stages (fix, accept or reject, full review with a score out of 100). AI assists, humans decide.

Built on the AWS Serverless Starter: TypeScript, AWS CDK, API Gateway HTTP API, Lambda, DynamoDB, S3, Step Functions, Bedrock and Cognito-authenticated deployment by default, with a React frontend in [`web/`](web/README.md).

**Nothing deploys automatically.** Installing, testing, running locally and `cdk synth` don't create AWS resources. `cdk bootstrap` and `cdk deploy` are explicit, owner-run AWS actions.

## What it does

1. **Upload**: `.zip`, `.tar.gz`, `.ipynb` or source files go straight to S3 with a short-lived, size-limited link.
2. **Safe extraction**: archives are read in memory with size, count and path limits. Datasets, binaries and unsafe paths are skipped. Uploaded code is never run.
3. **Secret and personal-data scan**: keys, tokens, passwords, emails, phone, PAN, Aadhaar and card numbers are masked before any model sees them, and exposed secrets become findings of their own.
4. **AI Insights**: Bedrock returns structured JSON (summary, findings with severity, evidence file and location, and a fix). Long files are split into line-aware chunks and every readable extracted file is covered; incomplete coverage prevents a completed report. Output is validated; anything invalid is requested once more and never shown as a finding, and findings that cite files that weren't uploaded are dropped.
5. **AI Judge**: a second prompt compares the description with the findings, lists conflicts, and asks the team 2 or 3 questions.
6. **Three-stage review** with at least one assigned reviewer per stage, every assigned reviewer required, completed checklists for pass/accept/score decisions, no self-review, written reasons for rejections, and reviewer finding overrides.
7. **Report**: score with criterion breakdown, findings, Q&A, decision history and the audit log; printable to PDF.

See [`docs/frontend-contract.md`](docs/frontend-contract.md) for the API and rules, and [`architecture.md`](architecture.md) for the design.

## Prerequisites

- Node.js 20 or newer and pnpm 11.25.0 (pinned in `package.json`).
- For deployment only: an AWS account, a Region where your chosen Bedrock model is available, credentials, and permission to create the stack's resources.

## Run the whole platform locally (no AWS account)

```bash
pnpm install
pnpm dev:api                 # http://localhost:3000 — real handler and pipeline, in memory

# second terminal
cd web
pnpm install
cp .env.example .env.local   # VITE_API_BASE_URL=http://localhost:3000, VITE_AUTH_ENABLED=false
pnpm dev                     # http://localhost:5173
```

The local API runs the same Lambda handler and analysis pipeline as AWS, with in-memory storage and the **heuristic analyser** (rule-based, no model). Pick a demo role on the landing page. Data is lost when the process stops.

To use real Bedrock calls locally, with AWS credentials in your shell: `ANALYZER=bedrock BEDROCK_MODEL_ID=global.anthropic.claude-haiku-5-5 pnpm dev:api`. Other options: `PORT`, `CORS_ORIGINS`, `PIPELINE_DELAY_MS` (pause between steps so progress is visible), `MAX_UPLOAD_MB`.

### Demo script

Uses the sample notebooks in [`samples/`](samples/README.md):

1. As **Asha Rao** (project team), submit `fixable-credit-scoring-v1.ipynb` with a description that claims "Reported accuracy: 94%".
2. AI Insights flags *Accuracy is reported on the training data only*; the AI Judge points out the conflict with the 94% claim. Answer the questions.
3. As **Meera Iyer** (Stage 1), request fixes. As Asha, upload `fixable-credit-scoring-v2.ipynb` and answer again.
4. Pass Stage 1 (Meera, Daniel), accept Stage 2 (Priya, Arjun), score Stage 3 (Kavita, Sam). Ratings 8, 7, 6, 9, 8 give **75 — approved**.
5. Open the Report tab. Try `unsafe-resume-screener.ipynb` as Vikram to see secrets, personal data, a protected attribute and a prompt-injection attempt caught.

## Checks

```bash
pnpm test        # backend: workflow rules, scoring, extraction, scanning, analysers, API end to end
pnpm typecheck
pnpm cdk:synth
cd web && pnpm test && pnpm build
```

The frontend's flow tests drive the UI against the real backend handler in memory; they're skipped if the root dependencies aren't installed. `cd web && pnpm test:e2e` runs the full review lifecycle in Chromium against the local API and Vite frontend; install its browser once with `pnpm exec playwright install chromium`.

## AWS deployment (owner-run only)

1. Review [`docs/free-tier.md`](docs/free-tier.md). This stack adds S3, Step Functions, an on-demand DynamoDB table and Bedrock model calls, which have their own pricing.
2. Make sure the account can invoke the Bedrock model in your Region. For Anthropic models, AWS may ask for a one-time use-case form in the Bedrock console.
3. Inspect, then deploy:

   ```bash
   AWS_PROFILE=your-profile AWS_REGION=your-region pnpm cdk:synth
   AWS_PROFILE=your-profile AWS_REGION=your-region pnpm cdk diff
   AWS_PROFILE=your-profile AWS_REGION=your-region pnpm cdk:deploy \
     -c corsOrigins=http://localhost:5173,https://your-frontend.example
   ```

   If the account hasn't been bootstrapped for CDK in that Region, run `pnpm exec cdk bootstrap aws://ACCOUNT_ID/REGION --profile your-profile` first.

### Context options

| Option | Default | Effect |
| --- | --- | --- |
| `enableCognitoAuth` | `true` | Adds a Cognito user pool, JWT authorizer and `admin` group. Set explicitly to `false` only for an isolated demo; demo mode allows role impersonation and is not secure. |
| `corsOrigins` | `http://localhost:5173` | Exact origins allowed by the API and the upload bucket. |
| `analyzer` | `bedrock` | `heuristic` uses the rule-based analyser and makes no model calls. |
| `bedrockModelId` | `global.anthropic.claude-haiku-5-5` | Any Bedrock model or inference profile ID that supports tool use in the Converse API. |
| `uploadRetentionDays` | `30` | Original uploads and derived work/cache objects are deleted after this many days. Confirm this duration against your data policy before deployment. |
| `auditRetentionDays` | unset | Audit decisions and events are retained indefinitely unless you set an explicit number of days. This is separate from upload retention. |
| `maxUploadMb` | `20` | Upload size limit. |
| `billingMode` | `provisioned` | Starter items table only (1 RCU / 1 WCU). The audit table is always on-demand. |

### Cognito

The CDK default enables Cognito. Put the Cognito outputs in `web/.env.local` (see [`web/README.md`](web/README.md)), sign up in the app, then make yourself the first admin:

```bash
aws cognito-idp admin-add-user-to-group --user-pool-id <CognitoUserPoolId> \
  --username <your email> --group-name admin
```

Sign out and in again so the token carries the group. As admin, set other people's roles and default stages on the Admin page. Configure Cognito email delivery before using this beyond a demo; the default sender has a low daily limit.

## Security and privacy

- Role-based access: teams see only their own projects (others get 404); reviewers and admins see all.
- In Cognito mode, the Cognito `admin` group is authoritative for admin privileges. Removing a member demotes their stored profile to reviewer on the next API request; role profiles alone cannot grant admin access.
- Encryption in transit (HTTPS only; the bucket denies non-TLS requests) and at rest (S3-managed keys, and DynamoDB's default encryption).
- Audit events are written to a separately keyed DynamoDB table, transactionally with project changes. The application can append and read events but has no event update/delete permission. By default they are retained indefinitely; `auditRetentionDays` enables DynamoDB TTL when an approved retention period is chosen.
- Deletion rule: original uploads, masked work data and analysis cache expire after `uploadRetentionDays` (default 30). Unmasked extracted text is deleted immediately after scanning; project records stay until you delete them. Confirm the 30-day upload default against the organization's data policy before deployment.
- File contents and project descriptions are treated as untrusted data: never executed, secrets and personal data are masked before model calls, file content is wrapped against prompt injection, and model output is schema-validated.
- AI findings can be wrong or incomplete. The platform supports compliance checks; it does not certify legal compliance.

## Cleanup

`pnpm cdk:destroy` removes the stack but **retains** its DynamoDB tables and the upload bucket to avoid accidental data loss; retained resources can keep incurring charges. After confirming the data can go, delete them in the AWS Console or CLI (empty the bucket first). Also review CloudWatch log groups and CDK bootstrap resources. Never run cleanup against an account or Region you haven't verified.

## Repository layout

- `src/handler.ts` — API Lambda: starter routes plus the audit API when its resources are configured.
- `src/audit/` — domain model, workflow rules, scoring, users and roles, stores, storage, extraction, scanning, analysers (heuristic and Bedrock), pipeline steps.
- `infra/` — CDK app and stack.
- `scripts/dev-api.ts` — local API server.
- `samples/` — good, fixable (v1 and v2) and unsafe sample notebooks.
- `test/` — backend tests.
- `web/` — React + TypeScript + Vite frontend.

# code_conquest
