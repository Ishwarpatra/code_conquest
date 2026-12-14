# Architecture and design

## Product boundary

codeconquest is an AI project audit and approval platform built on this serverless starter. The starter's `/health` and `/items` routes remain as a minimal example; the audit platform adds projects, analysis, the AI Judge, three-stage review and reports. The React frontend lives in `web/`.

## Runtime architecture

```mermaid
flowchart LR
    subgraph A[1. Auth and upload]
      WEB[React web app] -->|Sign in| COG[Cognito]
      WEB -->|HTTPS JSON + JWT| API[API Gateway HTTP API]
      API --> HANDLER[API Lambda]
      WEB -->|Size-limited presigned POST| S3[(Encrypted S3 uploads)]
      HANDLER --> DB[(DynamoDB project and profile table)]
      HANDLER --> EVENTS[(Append-only audit events table)]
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
    JUDGE -->|findings and answers| DB
    JUDGE -->|analysis events| EVENTS
    API -->|review and report routes| HANDLER
    subgraph C[4. Three-stage human review]
      FIX[Stage 1<br/>Fix] --> DECIDE[Stage 2<br/>Legal and ethics decision]
      DECIDE --> FULL[Stage 3<br/>Full review and ratings]
      FIX -->|Fixes requested| REUPLOAD[Owner uploads new version]
      REUPLOAD --> EXTRACT
    end
    JUDGE --> FIX
    DB --> SCORE[5. Weighted score and report]
    EVENTS --> SCORE
    FULL -->|all assigned reviewers complete| DB
    SCORE --> WEB
```

1. The user signs in (Cognito by default for CDK deployments, or an explicitly enabled demo role locally) and the API resolves their role.
2. `POST /projects` stores the project and returns a presigned POST limited to one key and the size limit. The browser uploads straight to S3.
3. The upload's EventBridge event starts the state machine: **start → extract → scan → analyse → judge**. Each task is retried; a catch runs **fail**, which marks the project for attention with a message.
4. Each step updates `status`, `progress` and `progressLabel`, which the web app polls. Unmasked extracted text is deleted immediately after the scan; masked text and model results live in S3 under `work/`, and a content-hash cache under `cache/` reuses results for unchanged inputs. The project description is scanned and masked before model calls too.
5. Reviewers submit decisions through the API, which enforces stage order and every other rule atomically.

## Data model

Two DynamoDB tables (on-demand) separate mutable project state from append-only audit evidence:

| Item | Keys | Contents |
| --- | --- | --- |
| Project | `pk=PROJECT#<id>`, `sk=META`, `gsi1pk=PROJECT` | name, description (claims), owner, version, status, progress, file, assignments per stage, insights, findings, questions and answers, reviews, score, `rev` |
| User | `pk=USER#<id>`, `sk=PROFILE`, `gsi1pk=USER` | name, role, title, default stages |
| Audit event | `pk=PROJECT#<id>`, `sk=EVENT#<timestamp>#<event-id>` | immutable timestamp, actor, action and detail; inserted transactionally with project changes |

Each project is one item, written with a revision check, so concurrent reviewers can't break the stage rules. Audit events are written in the same transaction but stored separately. Application roles have `PutItem` and report-read access on the event table, but no update or delete permissions; conditional writes prevent replacing an existing event. Audit TTL is unset by default (indefinite retention) and can be set with an approved `auditRetentionDays` policy. A conservative 350 KiB serialized-project limit rejects oversized records before DynamoDB's 400 KiB hard limit can fail the write. Every new project must have at least one reviewer assigned in each stage.

## Analysis approach

| Choice | Selected | Reason |
| --- | --- | --- |
| Model | Existing model on Bedrock, Converse API with a forced tool call | Structured JSON without training; schema-validated |
| Large projects | Split long files at line boundaries into ~59k-character chunks, analyze every chunk, then merge results hierarchically | Avoids truncation and a fixed batch ceiling; incomplete coverage fails the workflow |
| Code checking | Read only, never run | Avoids executing unknown code |
| Secrets and personal data | Regex scan and mask before the model | The model never sees them; secrets don't depend on the model noticing |
| Invalid output | Ask once more, then fail the step | Never shown as a finding |
| No model access | Heuristic analyser (`-c analyzer=heuristic`, and local dev) | Demo and tests without Bedrock |
| Final decision | Human reviewers | Accountability stays with people |

## Cost and safety defaults

- The audit table is on-demand: project items are several KB, which the starter's 1 WCU would throttle.
- Pipeline Lambda: 1024 MB, 10-minute timeout, reserved concurrency 3. API Lambda: 128 MB, reserved concurrency 5.
- Uploads capped at 20 MB; extraction capped at 400 files, 256 KB per file, 3 MB of text and 120 MB unpacked.
- Original uploads, work data and cache expire after 30 days by default (configurable); confirm the duration against the data policy before deployment.
- Audit events are separate from project snapshots and retained indefinitely unless `auditRetentionDays` is configured.
- Tables and the bucket are retained on `cdk destroy`.
- CDK enables Cognito by default. Demo mode requires the explicit `-c enableCognitoAuth=false` opt-out and is clearly labelled in the UI as not secure. A short post-upload polling window covers the asynchronous S3/EventBridge start delay.

## Repository structure

- `src/handler.ts` — HTTP routing; delegates audit routes to `src/audit/api.ts`.
- `src/audit/workflow.ts` — pure stage rules; `scoring.ts` — the score formula and bands.
- `src/audit/extract.ts`, `scan.ts` — safe extraction and masking.
- `src/audit/analyzer.ts` (heuristic + validation), `bedrock.ts` (Bedrock), `pipeline.ts` (steps), `pipeline-handler.ts` (Lambda entry).
- `src/audit/store.ts`, `storage.ts`, `users.ts` — persistence, S3 and identity.
- `infra/lib/aws-starter-stack.ts` — all AWS resources.
- `scripts/dev-api.ts` — local server.
- `web/` — frontend.

## Design direction

The frontend uses the Nodal visual language (near-black violet ground, purple/teal/amber accents, Inter Tight, a triangle motif), which replaces the earlier "Cloud Field Guide" direction.
