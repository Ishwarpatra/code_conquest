# Code Conquest architecture audit

**Audit date:** 2026-12-13
**Reference:** the supplied five-stage AI Project Audit & Approval Platform diagram
**Repository baseline:** `Ishwarpatra/code_conquest`, branch `main`, commit `227ac4a`

## Verdict

The repository already implements most of the pictured product: a React client, API Gateway and Lambda routes, Cognito, S3 uploads, EventBridge-triggered Step Functions, safe file processing, Bedrock analysis, DynamoDB-backed reviews, scoring and reports. The audit found several gaps between the documented intent and runtime behavior. The changes in this working copy close the main security, workflow and transparency gaps listed below.

The updated architecture diagram is in [`architecture.md`](architecture.md). This audit did not deploy AWS resources or push changes to GitHub.

## Domain findings

| Domain | Result | Evidence and change |
| --- | --- | --- |
| Identity and access | Aligned after change | CDK now enables Cognito by default. Demo identity impersonation requires the explicit `-c enableCognitoAuth=false` opt-out. Project access remains role-scoped in the API. |
| Upload and storage | Aligned with retention trade-off | Browser uploads use a short-lived presigned POST scoped to an exact key and size. S3 blocks public access, enforces TLS, and encrypts objects. Original uploads remain in S3 until the configured retention expiry, 30 days by default. |
| Extraction and privacy | Improved | Archives have path, count, file-size and total-unpacked limits; uploaded code is not executed. Secret/PII scanning now covers the project description as well as files. Unmasked extracted text is deleted after scanning instead of remaining in `work/` for the full retention period. |
| AI processing | Improved transparency | Step Functions orchestrates extraction, masking, analysis and judging. Bedrock output is schema-validated. The analyzer still limits content to 60,000 characters per file and six batches; reports now identify truncated and omitted files rather than implying every extracted file was analyzed. |
| Human review | Improved enforcement | Each new project must have at least one assigned reviewer for every stage. Stage 1 pass, Stage 2 accept and Stage 3 score decisions now require every stage checklist item to be checked. Existing assignment, stage-order, self-review and rejection-reason rules remain enforced by the backend. |
| Persistence and audit | Size guarded; audit durability remains limited | Project updates use optimistic revision checks. A 350 KiB serialized-item ceiling now returns a stable conflict before DynamoDB's 400 KiB hard limit. The audit history remains part of a mutable project item and is capped at 300 events; it is an activity log, not tamper-evident evidence. |
| Frontend | Improved | The new-project view now polls for up to two minutes after upload while the asynchronous S3/EventBridge event is pending. Review UI blocks incomplete positive decisions before sending them to the API. Reports show scores, criteria, findings, Q&A, decisions and the audit log. |

## Changes applied

- **Secure deployment default:** `infra/bin/aws-starter.ts` enables Cognito unless demo mode is explicitly requested. README and frontend contract guidance now match this behavior.
- **Privacy at the model boundary:** `src/audit/pipeline.ts` scans and masks description text before both Bedrock calls. The scan output stores masked description text and findings. The unmasked extracted intermediate is deleted after scanning and on pipeline failure where possible.
- **Consistent upload limit:** `extractUpload()` receives the configured maximum so the parser, API and S3 policy use the same limit.
- **Honest analysis coverage:** Bedrock batching reports which paths were included, truncated or omitted. Per-batch findings are validated against paths actually sent in that batch.
- **Human-review guardrails:** `src/audit/workflow.ts` requires reviewer coverage in all three stages and complete checklists for positive decisions. `ReviewTab.tsx` gives immediate feedback, while the backend remains authoritative.
- **DynamoDB safety margin:** project writes above 350 KiB receive `project_too_large` instead of failing at DynamoDB's 400 KiB boundary.
- **Async upload resilience:** the frontend polls during the initial EventBridge delay, with an expiring marker to avoid polling abandoned uploads indefinitely.
- **Architecture documentation:** `architecture.md` now diagrams authentication, upload, processing, human review, re-upload and scoring in one flow.

## Remaining risks and follow-up work

1. **P2 — Audit history is mutable and bounded.** `src/audit/workflow.ts` trims the history, and `src/audit/store.ts` rewrites the aggregate item. If decisions must serve as formal or regulatory evidence, move audit events to a separately keyed append-only store with restricted write/delete permissions and an explicit retention policy.
2. **P2 — Cognito group removal does not revoke a stored admin profile.** `src/audit/users.ts` promotes a profile when the token contains the `admin` group but does not demote it when that claim disappears. Define whether database roles or the Cognito group is authoritative, then make role revocation follow that policy.
3. **P2 — Bedrock coverage remains bounded.** Files longer than 60,000 characters are partially sent, and content beyond six batches is omitted. The report now makes that visible, but high-assurance reviews may need incremental chunking and a complete-file coverage requirement.
4. **P2 — UI test coverage stops short of the full successful review lifecycle.** Backend/API tests cover the complete scoring/report flow. Add one browser-level success test that exercises Stage 1 approvals, Stage 2 acceptances, Stage 3 ratings and final report rendering, plus a fix/re-upload loop.
5. **P2 — Original uploads remain sensitive data.** Encryption and lifecycle expiry reduce exposure, but original source files stay in S3 until the retention rule expires. Confirm that the 30-day default matches the intended data policy.

## Verification

- Backend: **52 tests passed** across 7 files.
- Frontend: **36 tests passed** across 6 files; TypeScript check and production build passed.
- Backend TypeScript check passed.
- `cdk synth` passed without deploying resources; its output confirms `CognitoAuthEnabled: "true"` by default.
- `git diff --check` passed.
