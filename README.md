# codeconquest

<img src="web/public/favicon.svg" alt="codeconquest icon" width="40" align="right" />

**Live demo: [https://codeconquest.d3muswh0m64h05.amplifyapp.com](https://codeconquest.d3muswh0m64h05.amplifyapp.com)** (sign in or create an account; use made-up data only)

![codeconquest: Ship AI that has been checked](web/public/social-preview.png)

**AI project audit and approval platform.** Teams upload an AI project; Amazon Bedrock analyses the actual files; an AI Judge questions where the team's claims and the code disagree and approves or rejects; an AI Council of specialist robots, sized to the project, discusses it, questions the team, debates and agrees a score out of 100. Reviewers keep read-only access and can add or dismiss findings; every AI verdict is in the audit log.

**Verified proof of work for students.** Students can do real work but can't show it in a way others trust. codeconquest lets a student upload a project; Amazon Bedrock reads the actual files; an AI Judge questions where their claims and the code disagree; then mentors take it through three stages (fix, accept or reject, full review with a score out of 100). Once it is signed off, the student can switch on a **public evidence page** that a recruiter opens with no account: the score, who signed it off, what the AI found, and a SHA-256 fingerprint of the exact file that was reviewed. AI assists, mentors decide.

| Who | What they get |
| --- | --- |
| **Student** | Fixes before anyone sees the work, and a link that proves it. |
| **Mentor** | An evidence-backed checklist and a score, instead of reading every file. |
| **Recruiter** | A read-only page they can trust, with no sign-up and no source code exposed. |

Built on the AWS Serverless Starter: TypeScript, AWS CDK, API Gateway HTTP API, Lambda, DynamoDB, S3, EventBridge, Step Functions, Bedrock and Cognito-authenticated deployment by default, with a React frontend in [`web/`](web/README.md). The live app is hosted on AWS Amplify Hosting; the stack also includes an optional CloudFront and private-bucket hosting path (`enableWebHosting`) that needs a verified AWS account.

**Brand assets:** the favicon is [`web/public/favicon.svg`](web/public/favicon.svg) and the social preview (1200 x 630, used for link cards) is [`web/public/social-preview.png`](web/public/social-preview.png). Both are linked from [`web/index.html`](web/index.html). Link crawlers need an absolute image URL, so the two `social-preview.png` meta tags point at the live address; change them if the site moves.

**Nothing deploys automatically.** Installing, testing, running locally and `cdk synth` don't create AWS resources. `cdk bootstrap` and `cdk deploy` are explicit, owner-run AWS actions.

## What it does

1. **Upload**: `.zip`, `.tar.gz`, `.ipynb` or source files go straight to S3 with a short-lived, size-limited link.
2. **Safe extraction**: archives are read in memory with size, count and path limits. Datasets, binaries and unsafe paths are skipped. Uploaded code is never run.
3. **Secret and personal-data scan**: keys, tokens, passwords, emails, phone, PAN, Aadhaar and card numbers are masked before any model sees them, and exposed secrets become findings of their own.
4. **AI Insights**: Bedrock returns structured JSON (summary, findings with severity, evidence file and location, and a fix); "Help me fix this" on a finding adds a short, shown-only code edit. Large projects are summarised file by file, then combined. Output is validated; anything invalid is requested once more and never shown as a finding, and findings that cite files that weren't uploaded are dropped.
5. **AI Judge**: a second prompt compares the description with the findings, lists conflicts and asks the team 2 to 4 questions (including whether this already exists); an animated robot judge then approves or rejects with reasons. The owner is asked before each move on.
6. **AI Council**: sized by rule, from no council for one small clean file to 12 seats for a large or risky zip. Phase 1: discussion by area; phase 2: the council's own questions to the team; phase 3: debate, stances and a consensus. The score is a triangle gauge in green, amber or red, with the issues to fix.
7. **Report**: score with criterion breakdown, findings, Q&A, the judge's verdict, the council's stances and the audit log; printable to PDF.
8. **Optional human review**: when creating a project the team chooses whether a human must accept the result (on by default). If so, after the AI Judge or AI Council scores it the project shows **Waiting for human review** on the dashboard; a reviewer or admin accepts it (the score becomes final) or sends it back with a reason (the team uploads a new version).
9. **Public evidence page** (opt-in, revocable): once the score is final the student switches on a link anyone can open without an account. It is an allow-list: score and breakdown, who signed off and when, the AI's findings and status, and the file's SHA-256. It never includes source code, evidence excerpts, mentor comments, the student's answers or the audit log, and free text is masked with the same rules as the secret scan. Uploading a new version, or switching it off, stops the old link at once.

See [`docs/frontend-contract.md`](docs/frontend-contract.md) for the API and rules, and [`architecture.md`](architecture.md) for the design.

## Tech stack

- **Backend:** TypeScript on Node.js 22 Lambda functions, AWS SDK v3, `fflate` for safe in-memory archive reading.
- **Infrastructure:** AWS CDK v2 (TypeScript), one stack, everything defined in [`infra/lib/aws-starter-stack.ts`](infra/lib/aws-starter-stack.ts).
- **Frontend:** React 19, Vite, TypeScript, AWS Amplify Auth library (Cognito sign-in only), hosted on AWS Amplify Hosting.
- **Tests:** Vitest (backend) and Vitest with Testing Library (frontend flows against the real handler).
- **Tooling:** pnpm workspaces, `tsx` for the local API.

## AWS services

Each one does a job in the request-to-result flow below.

| Service | What it does here |
| --- | --- |
| **Amazon Cognito** | Sign-in, JWT authorizer for the API, `admin` group for managing roles. |
| **Amazon API Gateway (HTTP API)** | The HTTPS entry point for the web app; validates the Cognito JWT before the Lambda runs. |
| **AWS Lambda** | API handler (routes, role and stage rules) and the pipeline steps (extract, scan, analyse, judge). |
| **AWS Amplify Hosting** | Serves the web app over HTTPS. This is the live URL, and the page a recruiter opens. (The stack can instead use CloudFront with a private S3 bucket, `enableWebHosting`, which needs a verified AWS account.) |
| **Amazon S3** | Two private buckets: size-limited presigned uploads, masked work data and analysis cache (lifecycle rules delete them after 30 days), and the web app's static files. |
| **Amazon EventBridge** | Turns the S3 "Object Created" event into the start of an analysis. |
| **AWS Step Functions** | Runs the analysis as retried steps with a failure path that flags the project for attention. |
| **Amazon Bedrock** | AI Insights and AI Judge through the Converse API, with a forced tool call so output is schema-validated JSON. |
| **Amazon DynamoDB** | Single-table store for projects, findings, reviews, audit log and user roles, written with a revision check. |

## Architecture

```mermaid
flowchart LR
    RECRUITER[Recruiter<br/>no account] --> AMP[AWS Amplify Hosting<br/>React web app]
    STUDENT[Student or mentor] --> AMP
    AMP --> WEB
    RECRUITER -->|GET /public/evidence/token<br/>no sign-in, allow-listed and masked| API
    subgraph A[1. Auth and upload]
      WEB[React web app] -->|Sign in| COG[Cognito]
      WEB -->|HTTPS JSON + JWT| API[API Gateway HTTP API]
      API --> HANDLER[API Lambda]
      WEB -->|Size-limited presigned POST| S3[(Encrypted S3 uploads)]
      HANDLER --> DB[(DynamoDB audit table)]
    end
    S3 -->|Object Created| EB[EventBridge]
    EB --> SF[Step Functions]
    subgraph B[2–3. Safe processing and AI analysis]
      SF --> EXTRACT[Safe extract and parse<br/>never execute uploaded code]
      EXTRACT --> MASK[Secret and PII masking<br/>files and project description]
      MASK --> CHUNK[File-by-file batches<br/>coverage tracked]
      CHUNK --> INSIGHTS[Bedrock AI Insights]
      INSIGHTS --> JUDGE[Bedrock AI Judge<br/>claims, conflicts, questions]
    end
    EXTRACT -->|temporary raw extraction| S3
    MASK -->|masked work data| S3
    INSIGHTS -->|cache and results| S3
    JUDGE -->|findings, answers, audit events| DB
    API -->|review and report routes| HANDLER
    subgraph C[4. Three-stage mentor review]
      FIX[Stage 1<br/>Fix] --> DECIDE[Stage 2<br/>Legal and ethics decision]
      DECIDE --> FULL[Stage 3<br/>Full review and ratings]
      FIX -->|Fixes requested| REUPLOAD[Student uploads new version]
      REUPLOAD --> EXTRACT
    end
    JUDGE --> FIX
    DB --> SCORE[5. Weighted score and report]
    FULL -->|all assigned mentors complete| DB
    SCORE --> WEB
    SCORE -->|student switches on sharing| EVIDENCE[6. Public evidence page<br/>score, sign-offs, findings, file SHA-256]
    EVIDENCE --> API
```

One real request, end to end: the student uploads a notebook (`POST /projects` returns a presigned URL, the browser uploads to S3), S3 emits an event, EventBridge starts Step Functions, Lambda extracts and masks the files and records the file's SHA-256, Bedrock produces findings and the AI Judge's questions, DynamoDB records the results, and the web app polls the project until it is ready for mentors. After sign-off, `PUT /projects/{id}/share` creates an unguessable link; a recruiter opens the web app from Amplify Hosting and API Gateway calls Lambda, which reads DynamoDB and returns only the allow-listed, masked summary. More detail is in [`architecture.md`](architecture.md).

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

To use real Bedrock calls locally, with AWS credentials in your shell: `ANALYZER=bedrock BEDROCK_MODEL_ID=global.anthropic.claude-haiku-5-5 pnpm dev:api`. Other options: `PORT`, `CORS_ORIGINS`, `PIPELINE_DELAY_MS` (pause between steps so progress is visible), `AI_DELAY_MS` (pause before the judge and council run, default 4000 ms with the heuristic analyser), `MAX_UPLOAD_MB`.

### Demo script

Uses the sample notebooks in [`samples/`](samples/README.md):

1. As **Asha Rao** (project team), submit `fixable-credit-scoring-v1.ipynb` with a description that claims "Reported accuracy: 94%".
2. AI Insights flags *Accuracy is reported on the training data only*. Click **Help me fix this** on it, then **Continue to the AI Judge**. The judge points out the conflict with the 94% claim; answer its questions and it rejects this version.
3. Upload `fixable-credit-scoring-v2.ipynb`, continue and answer again: the judge approves. Send it to the AI Council, answer the council's own questions, and watch the debate end in a score.
4. Try `good-demand-forecast.ipynb`: one small clean file takes the fast track with no council (or convene one anyway).
7. Try `unsafe-resume-screener.ipynb` as Vikram to see secrets, personal data, a protected attribute and a prompt-injection attempt caught.
5. With **Ask a human reviewer** left ticked, the scored project shows *Waiting for human review*. As **Meera Iyer** (reviewer), accept it (or send it back with a reason).
6. As Asha, open the Report tab and choose **Create public evidence page**. Use **Preview as a recruiter** (or open the link in a private window): no sign-in, and no code, comments or answers on the page. Switch it off and reload to see the link stop working.

## Checks

```bash
pnpm test        # backend: workflow rules, scoring, extraction, scanning, analysers, API end to end
pnpm typecheck
pnpm cdk:synth
cd web && pnpm test && pnpm build
```

The frontend's flow tests drive the UI against the real backend handler in memory; they're skipped if the root dependencies aren't installed.

## AWS deployment (owner-run only)

1. Review [`docs/free-tier.md`](docs/free-tier.md). This stack adds S3, CloudFront, Step Functions, an on-demand DynamoDB table and Bedrock model calls, which have their own pricing.
2. Make sure the account can invoke the Bedrock model in your Region. For Anthropic models, AWS may ask for a one-time use-case form in the Bedrock console.
3. Inspect, then deploy the backend and the hosting:

   ```bash
   AWS_PROFILE=your-profile AWS_REGION=your-region pnpm cdk:synth
   AWS_PROFILE=your-profile AWS_REGION=your-region pnpm cdk diff
   AWS_PROFILE=your-profile AWS_REGION=your-region pnpm cdk:deploy
   ```

   If the account hasn't been bootstrapped for CDK in that Region, run `pnpm exec cdk bootstrap aws://ACCOUNT_ID/REGION --profile your-profile` first. With `enableWebHosting` the CloudFront address is added to the API and upload-bucket CORS allowlists for you. If you host the frontend elsewhere (for example Amplify Hosting), deploy with `-c enableWebHosting=false -c corsOrigins=https://your-site` so the API and uploads accept it.
4. Publish the web app. Put the stack outputs in `web/.env.local` (`VITE_API_BASE_URL` = `ApiUrl`, `VITE_AUTH_ENABLED=true`, `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_APP_CLIENT_ID`, `VITE_AWS_REGION`; see [`web/README.md`](web/README.md)), then build and upload it:

   ```bash
   cd web && pnpm install && pnpm build
   aws s3 sync dist s3://<WebBucketName> --delete --profile your-profile
   aws cloudfront create-invalidation --distribution-id <WebDistributionId> --paths "/*" --profile your-profile
   ```

5. Open the `WebUrl` output. That is the deployed URL.

### Context options

| Option | Default | Effect |
| --- | --- | --- |
| `enableCognitoAuth` | `true` | Adds a Cognito user pool, JWT authorizer and `admin` group. Set explicitly to `false` only for an isolated demo; demo mode allows role impersonation and is not secure. |
| `enableWebHosting` | `true` | Creates the private web bucket and CloudFront distribution (needs a verified AWS account). Set `false` to host the frontend elsewhere; the live demo uses `false` with Amplify Hosting. |
| `corsOrigins` | `http://localhost:5173` | Extra exact origins allowed by the API and the upload bucket. With `enableWebHosting`, the CloudFront address is added too. |
| `analyzer` | `bedrock` | `heuristic` uses the rule-based analyser and makes no model calls. |
| `bedrockModelId` | `global.anthropic.claude-haiku-5-5` | Any Bedrock model or inference profile ID that supports tool use in the Converse API. |
| `uploadRetentionDays` | `30` | Uploads, extracted text and cached results are deleted after this many days. |
| `maxUploadMb` | `20` | Upload size limit. |
| `billingMode` | `provisioned` | Starter items table only (1 RCU / 1 WCU). The audit table is always on-demand. |
| `apiRateLimit` / `apiBurstLimit` | `20` / `40` | API-wide requests per second and short burst. Project submission and the public evidence page have tighter fixed limits (see Limits). |
| `reserveConcurrency` | `false` | Reserves Lambda concurrency (5 API, 3 pipeline). Leave off on new accounts: their total limit is often 10, and Lambda needs 10 left unreserved, so reserving makes the deploy fail. |
| `monthlyBudgetUsd` + `budgetEmail` | off | Creates a monthly cost budget that emails at 80% actual and 100% forecast. |

### Cognito

The CDK default enables Cognito. Put the Cognito outputs in `web/.env.local` (see [`web/README.md`](web/README.md)), sign up in the app, then make yourself the first admin:

```bash
aws cognito-idp admin-add-user-to-group --user-pool-id <CognitoUserPoolId> \
  --username <your email> --group-name admin
```

Sign out and in again so the token carries the group. As admin, set other people's roles on the Admin page. Configure Cognito email delivery before using this beyond a demo; the default sender has a low daily limit.

## Security and privacy

- Role-based access: students see only their own projects (others get 404); mentors and admins see all.
- The one public route, `GET /public/evidence/{token}`, is opt-in per project and only for a fully signed-off version. The token is 128+ bits of randomness compared in constant time; unknown, wrong, revoked and stale links all return the same 404, so links can't be probed. Responses are `no-store` and `noindex`, and the page copies only allow-listed fields (tested in `test/audit-evidence.test.ts`). The token sits in the URL fragment of the web link, so it is never sent in a `Referer` header.
- Static hosting is HTTPS only. With `enableWebHosting` the web bucket is private and only CloudFront can read it (TLS 1.2+, security headers).
- Use made-up data in demos: no real personal, medical or payment data. The samples are synthetic, and the scanner masks anything that looks real.
- Encryption in transit (HTTPS only; the bucket denies non-TLS requests) and at rest (S3-managed keys, and DynamoDB's default encryption).
- An audit log records every upload, analysis, answer, AI verdict, council phase, score and finding override.
- Deletion rule: original uploads, masked work data and analysis cache expire after `uploadRetentionDays` (default 30). Unmasked extracted text is deleted immediately after scanning; project records stay until you delete them.
- File contents and project descriptions are treated as untrusted data: never executed, secrets and personal data are masked before model calls, file content is wrapped against prompt injection, and model output is schema-validated.
- AI findings can be wrong or incomplete. The platform supports compliance checks; it does not certify legal compliance.

## Limits

Limits work in two layers, so one noisy user or a flood of requests can't run up the bill or lock everyone out.

| Layer | Limit | Why |
| --- | --- | --- |
| API Gateway (whole API) | 20 requests/s, burst 40 | Stops floods before any Lambda runs |
| API Gateway, `POST /projects` and `/versions` | 1/s, burst 3 | Each one starts an AI analysis |
| API Gateway, public evidence page | 5/s, burst 10 | Open to anyone with no sign-in |
| Per user, changes (POST/PUT/PATCH/DELETE) | 60 per minute | One user can't use everyone's share |
| Per user, new projects and versions | 10 per day | Caps the Bedrock cost each user can cause |
| Per visitor address, evidence page | 30 per minute | Counted on a one-way hash of the address, never the address itself |
| Per student | 25 projects, 10 versions each | Keeps stored data small |
| Upload size | 20 MB (S3 enforces it on the upload link) | Zip bombs and huge files |
| Archives | entry count, unpacked size and per-file caps | Read in memory, never run |
| AI call | 4,096 output tokens, 6 batches per analysis | Bounds one analysis |
| Pipeline | 10-minute Lambda timeout, 30-minute state machine, 2 retries per step | No runaway runs |

Over a per-user limit the API answers `429 rate_limited` with a `Retry-After` header. The counters live in a small DynamoDB table (`LimitsTable`) that deletes each count automatically when its window ends. This is the same job Redis would do, without paying for an always-on cache node or running a VPC, and DynamoDB is an allowed database for this event. Large cached results (the AI analysis cache) are kept in S3 instead, because DynamoDB items are capped at 400 KB. If the counter table has an error, requests are allowed through rather than blocking the site. The limits are in `src/audit/limits.ts` and tested in `test/audit-limits.test.ts`.

## Cleanup

`pnpm cdk:destroy` removes the stack (including the web bucket and CloudFront distribution, which can be rebuilt from `web/dist`) but **retains** both DynamoDB tables and the upload bucket to avoid accidental data loss; retained resources can keep incurring charges. After confirming the data can go, delete them in the AWS Console or CLI (empty the bucket first). Also review CloudWatch log groups and CDK bootstrap resources. Never run cleanup against an account or Region you haven't verified.

## Repository layout

- `src/handler.ts` — API Lambda: starter routes plus the audit API when its resources are configured.
- `src/audit/` — domain model, workflow rules, scoring, users and roles, stores, storage, extraction, scanning, analysers (heuristic and Bedrock), pipeline steps, and `evidence.ts` (the public evidence page's allow-list).
- `infra/` — CDK app and stack.
- `scripts/dev-api.ts` — local API server.
- `samples/` — good, fixable (v1 and v2) and unsafe sample notebooks.
- `test/` — backend tests.
- `web/` — React + TypeScript + Vite frontend.

## AI tools and open-source libraries used

- **AI coding tools:** Claude Code (Anthropic) and GitHub Copilot's coding agent were used to write and review code. All of it is read, tested and explainable by the team.
- **Starter template:** the AWS Serverless Starter this repository was built on (the `/health` and `/items` example routes).
- **Libraries:** `aws-cdk-lib`, `constructs`, the AWS SDK for JavaScript v3, `fflate`, React, Vite, `aws-amplify` (Auth only), `@fontsource-variable/inter-tight`, Vitest, Testing Library, `tsx`, `esbuild`. Exact versions are pinned in `package.json` and `web/package.json`.
- **Sample data:** the notebooks in `samples/` are synthetic. The "keys" in `unsafe-resume-screener.ipynb` are AWS's published documentation examples, included on purpose to prove the secret scanner catches and masks them. They are not credentials.
