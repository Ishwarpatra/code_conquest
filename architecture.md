# Architecture and design

## Product boundary

codeconquest turns a student's project into proof others can trust. It is built on this serverless starter: the starter's `/health` and `/items` routes remain as a minimal example; the platform adds projects, analysis, the AI Judge, three-stage mentor review, reports and an opt-in public evidence page. The React frontend lives in `web/` and is hosted on AWS Amplify Hosting (the stack can alternatively host it on a private S3 bucket behind CloudFront).

Three people use it: a **student** who submits work, **mentors** who sign it off, and a **recruiter** who opens the student's evidence link with no account.

## Runtime architecture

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
    subgraph C[4. AI Judge and AI Council]
      GATE1{Continue?} --> VERDICT[AI Judge<br/>questions, then approve or reject]
      VERDICT -->|reject| REUPLOAD[Owner uploads new version]
      REUPLOAD --> EXTRACT
      VERDICT -->|approve| GATE2{Council needed?}
      GATE2 -->|fast track| FAST[Judge ratings give the score]
      GATE2 -->|standard or full| COUNCIL[Council: discuss, ask the team, debate]
    end
    JUDGE --> GATE1
    DB --> SCORE[5. Weighted score and report]
    FAST --> DB
    COUNCIL -->|stances and ratings| DB
    SCORE --> WEB
    SCORE -->|student switches on sharing| EVIDENCE[6. Public evidence page<br/>score, sign-offs, findings, file SHA-256]
    EVIDENCE --> API
```

1. The user signs in (Cognito by default for CDK deployments, or an explicitly enabled demo role locally) and the API resolves their role.
2. `POST /projects` stores the project and returns a presigned POST limited to one key and the size limit. The browser uploads straight to S3.
3. The upload's EventBridge event starts the state machine: **start → extract → scan → analyse → judge**. Each task is retried; a catch runs **fail**, which marks the project for attention with a message.
4. Each step updates `status`, `progress` and `progressLabel`, which the web app polls. Unmasked extracted text is deleted immediately after the scan; masked text and model results live in S3 under `work/`, and a content-hash cache under `cache/` reuses results for unchanged inputs. The project description is scanned and masked before model calls too.
5. The owner chooses to continue at two points: after AI Insights, and after the AI Judge approves. Each of the judge's verdict and the council's phases runs as a background task: the API saves the new status and invokes the pipeline Lambda asynchronously with an `AiTask` (`src/audit/dispatch.ts`); the app polls. A failed task sets `aiError` and the owner can retry. Locally and in tests the same task runs in process (`src/audit/ai-tasks.ts`).
6. The council is sized by `planCouncil` (`src/audit/council.ts`): fast, standard or full tier, with specialists called by what the findings and description show, up to 12 seats, and seating shuffled by a seed.
7. If the team asked for a human review (the default), a scored project waits in `awaiting_human` until a reviewer or admin calls `POST /projects/{id}/human-review` with `accept` (it becomes `scored`) or `reject` and a reason (it becomes `rejected`).

## Public evidence page

| Choice | Selected | Reason |
| --- | --- | --- |
| Who can switch it on | The student only, and only once the score is final | Nothing is public until the student chooses; the AI and any human review are complete first |
| What is shown | An allow-list built in `src/audit/evidence.ts`: score, sign-offs, findings and status, AI summary, file SHA-256 | Adding a field is a deliberate code change, not an accident of serialising the project |
| What is never shown | Source code, evidence excerpts, reviewer comments, the student's answers, the audit log, user ids, storage keys | These can contain secrets, personal data or candid feedback |
| Free text | Run through the same masking rules as the pre-model scan | A description that mentions an email is masked before it is published |
| Link secret | `<projectId>.<two UUIDs, 244 bits>`, compared in constant time | Unguessable; no index or scan is needed to look it up |
| Failure answers | Unknown, wrong, revoked and stale links return an identical 404 | Links can't be probed to learn what exists |
| Staleness | The link is valid only for `share.version`; uploading a new version removes it | The page can never describe work that was not signed off |
| Trust anchor | SHA-256 of the uploaded bytes, recorded by the pipeline's extract step | A recruiter can hash the file the student gives them and compare |

The fingerprint proves which file was reviewed; it does not prove the student wrote it. That is why the AI Judge's questions, the council's score, any human reviewer and the findings stay visible on the page.

## Data model

One DynamoDB table (on-demand), single-table layout:

| Item | Keys | Contents |
| --- | --- | --- |
| Project | `pk=PROJECT#<id>`, `sk=META`, `gsi1pk=PROJECT` | name, description (claims), owner, version, status, progress, file, insights, findings (with fix suggestions), questions and answers, judge verdict, council (plan, statements, questions, debate, stances), score, audit log, `rev` |
| User | `pk=USER#<id>`, `sk=PROFILE`, `gsi1pk=USER` | name, role, title |

Each project is one item, written with a revision check, so concurrent writes can't break the flow rules. A conservative 350 KiB serialized-item limit rejects oversized records before DynamoDB's 400 KiB hard limit can fail the write.

## Analysis approach

| Choice | Selected | Reason |
| --- | --- | --- |
| Model | Existing model on Bedrock, Converse API with a forced tool call | Structured JSON without training; schema-validated |
| Large projects | Batch files (~60k characters each, up to 6), then combine | Simpler than a search index |
| Code checking | Read only, never run | Avoids executing unknown code |
| Secrets and personal data | Regex scan and mask before the model | The model never sees them; secrets don't depend on the model noticing |
| Invalid output | Ask once more, then fail the step | Never shown as a finding |
| No model access | Heuristic analyser (`-c analyzer=heuristic`, and local dev) | Demo and tests without Bedrock |
| Final decision | Human reviewers | Accountability stays with people |

## Cost and safety defaults

- The audit table is on-demand: project items are several KB, which the starter's 1 WCU would throttle.
- Pipeline Lambda: 1024 MB, 10-minute timeout, reserved concurrency 3. API Lambda: 128 MB, reserved concurrency 5.
- Uploads capped at 20 MB; extraction capped at 400 files, 256 KB per file, 3 MB of text and 120 MB unpacked.
- Uploads, work data and cache expire after 30 days (configurable).
- Tables and the bucket are retained on `cdk destroy`.
- CDK enables Cognito by default. Demo mode requires the explicit `-c enableCognitoAuth=false` opt-out and is clearly labelled in the UI as not secure. A short post-upload polling window covers the asynchronous S3/EventBridge start delay.

## Repository structure

- `src/handler.ts` — HTTP routing; delegates audit routes to `src/audit/api.ts`.
- `src/audit/workflow.ts` — pure flow rules; `council.ts` — council sizing and seating; `ai-tasks.ts` — background AI steps; `scoring.ts` — the score formula and bands.
- `src/audit/extract.ts`, `scan.ts` — safe extraction and masking.
- `src/audit/analyzer.ts` (heuristic + validation), `bedrock.ts` (Bedrock), `pipeline.ts` (steps), `pipeline-handler.ts` (Lambda entry).
- `src/audit/store.ts`, `storage.ts`, `users.ts` — persistence, S3 and identity.
- `infra/lib/aws-starter-stack.ts` — all AWS resources.
- `scripts/dev-api.ts` — local server.
- `web/` — frontend.

## Design direction

The frontend uses the Nodal visual language (near-black violet ground, purple/teal/amber accents, Inter Tight, a triangle motif), which replaces the earlier "Cloud Field Guide" direction.
