# API contract (codeconquest)

The web app in `web/` uses only the routes below. Request and response bodies are JSON. Errors are JSON with a stable `error` code and, for the audit routes, a human-readable `message`:

```json
{ "error": "not_ready", "message": "The AI Judge has not approved this version yet." }
```

Clients must not assume every response has a JSON body: `DELETE /items/{id}` returns 204 with no body, and gateways or proxies can return empty or HTML error pages. API Gateway's JWT authorizer answers `401 {"message":"Unauthorized"}` without an `error` field.

## Configuration values

After an owner-run CDK deployment, use these stack outputs in the frontend's `.env.local`:

| Output | Frontend variable |
| --- | --- |
| `ApiUrl` | `VITE_API_BASE_URL` |
| `CognitoAuthEnabled` | `VITE_AUTH_ENABLED` |
| `CognitoUserPoolId` | `VITE_COGNITO_USER_POOL_ID` (Cognito only) |
| `CognitoAppClientId` | `VITE_COGNITO_APP_CLIENT_ID` (Cognito only) |
| the stack's Region | `VITE_AWS_REGION` (Cognito only) |

These identifiers are not secrets. Never ship AWS access keys, secret keys, or other long-lived credentials to a browser.

**CORS.** The API and the upload bucket allow exactly the origins passed with `-c corsOrigins=...` (default `http://localhost:5173`). Use exact origins (scheme, host and port); avoid `*`.

## Identity

| Mode | How the caller is identified |
| --- | --- |
| Cognito (CDK deployment default) | `Authorization: Bearer <Cognito access token>` on every route except `/config` and `/health`. The API Gateway JWT authorizer validates it. The token's `sub` is the user ID. Members of the Cognito group `admin` are always admins. |
| Demo (`-c enableCognitoAuth=false`, or local dev) | `X-Demo-User: <demo user id>` from the list in `GET /config`. Anyone can act as anyone, and all callers share the data. For isolated demos only. |

Roles (`team`, `reviewer`, `admin`) and reviewer titles are stored by the API, not in the token. New Cognito users start as `team` with the name "New user" and set their name with `PUT /me`; an admin sets roles.

## Audit platform routes

| Method | Path | Who | Request | Success |
| --- | --- | --- | --- | --- |
| GET | `/config` | anyone | — | `{ authMode, maxUploadBytes, criteria, demoUsers }` |
| GET | `/me` | signed in | — | `{ user }` |
| PUT | `/me` | signed in | `{ name, title? }` | `{ user }` |
| GET | `/users` | reviewer, admin | — | `{ users }` |
| PUT | `/users/{id}` | admin | `{ role?, title? }` | `{ user }` |
| GET | `/projects` | signed in | — | `{ projects: ProjectSummary[] }` (teams see only their own) |
| POST | `/projects` | team, admin | `{ name, description, fileName, fileSize }` | 201 `{ project, upload }` |
| GET | `/projects/{id}` | owner, reviewer, admin | — | `{ project }` |
| POST | `/projects/{id}/versions` | owner | `{ fileName, fileSize }` | 201 `{ project, upload }` |
| POST | `/projects/{id}/answers` | owner | `{ answers: [{ questionId, answer }] }` | `{ project }` |
| POST | `/projects/{id}/advance` | owner | `{ convene? }` | `{ project }`. From `insights`: starts the AI Judge. From `judge_approved`: sends the project to the AI Council (or, on the fast track, scores it from the judge's ratings; `convene: true` opens a council anyway) |
| POST | `/projects/{id}/council/answers` | owner | `{ answers: [{ questionId, answer }] }` | `{ project }`. The council's own questions; the debate starts once all are answered |
| POST | `/projects/{id}/retry` | owner | — | `{ project }`. Runs a failed background AI step again |
| POST | `/projects/{id}/findings/{findingId}/suggest` | owner, reviewer, admin | — | `{ project }`. "Help me fix this": a short Bedrock-written explanation and code edit, stored on `finding.suggestion`. It is shown only; nothing is applied or run |
| POST | `/projects/{id}/findings` | reviewer, admin | `{ title, severity, category, file?, fix? }` | 201 `{ project }` |
| PATCH | `/projects/{id}/findings/{findingId}` | reviewer, admin | `{ status: "dismissed", reason }` or `{ status: "open" }` | `{ project }` |
| GET | `/projects/{id}/report` | owner, reviewer, admin | — | `{ report }` |
| PUT | `/projects/{id}/share` | owner | — | `{ project }` with `project.share = { token, version, sharedAt }`. Only when `status` is `scored`, else `409 share_not_ready`. Repeating it keeps the same link. |
| DELETE | `/projects/{id}/share` | owner | — | `{ project }` without `share`. The link stops working at once. |
| GET | `/public/evidence/{token}` | **anyone, no sign-in** | — | `{ evidence }` (see below), or `404 not_found` |

A team member asking for another team's project gets `404 not_found`, so projects are not revealed by ID.

### Public evidence page

`GET /public/evidence/{token}` is the only route that needs no identity header or JWT. The web app opens it at `#/evidence/<token>` and sends no `Authorization` or `X-Demo-User` header. `token` is `<projectId>.<secret>`.

```json
{ "evidence": {
  "project": { "name": "...", "studentName": "...", "claims": "...", "version": 1, "fileName": "...", "fileSize": 2048, "fileSha256": "…64 hex…" },
  "score": { "total": 75, "band": "approved", "reviewers": 2, "scoredAt": "...", "breakdown": [{ "label": "Feasibility", "weight": 25, "rating": 8, "points": 20 }] },
  "signoffs": [{ "stage": 1, "stageTitle": "Fix", "reviewerName": "...", "reviewerTitle": "...", "decision": "pass", "at": "..." }],
  "ai": { "analyser": "...", "summary": "...", "strengths": [], "conflictsFound": 0, "questionsAnswered": 2, "questionsTotal": 2,
          "findings": [{ "title": "...", "severity": "low", "category": "quality", "status": "open", "source": "ai" }] },
  "sharedAt": "...", "notice": "..." } }
```

Rules: it is an allow-list. It never returns source code, evidence excerpts, reviewer comments, the team's answers, the audit log, user ids or storage keys, and free text is masked with the scanner's rules. It returns `404 not_found` with the same body for an unknown, wrong, revoked or stale link (a newer version exists, or the project is no longer `scored`). Responses carry `cache-control: no-store`, `x-robots-tag: noindex, nofollow` and `referrer-policy: no-referrer`. `fileSha256` is the SHA-256 of the uploaded bytes, recorded when the pipeline reads the file.

### Uploading files

`POST /projects` and `POST /projects/{id}/versions` return an `upload` ticket:

```json
{ "url": "https://<bucket>.s3.<region>.amazonaws.com/", "fields": { "key": "uploads/<id>/v1/model.ipynb", "Policy": "...", "X-Amz-Signature": "..." }, "maxBytes": 20971520, "expiresAt": "..." }
```

Send `multipart/form-data` to `url` with every field in `fields`, then the file as the last field, named `file`. The link expires after 10 minutes, accepts only that exact key, and S3 rejects files larger than `maxBytes`. When the file lands, S3 starts the analysis; poll `GET /projects/{id}` until `status` leaves `analysing` (the app polls every 2 seconds and shows `progress` and `progressLabel`).

Accepted uploads: `.zip`, `.tar.gz`/`.tgz`, `.ipynb`, or a single source/doc file. Inside archives, datasets and model files (`.csv`, `.parquet`, `.pkl`, `.pt`, …), binaries, dependency folders, files over 256 KB and unsafe paths (`..`, absolute) are skipped and listed in `insights.filesSkipped`.

### Project status

`awaiting_upload` → `analysing` → `insights` (AI Insights ready; the owner chooses whether to continue) → `questions` (AI Judge questions open) → `judging` → `judge_approved` → `council_discuss` → `council_questions` → `council_debate` → `scored`

Side states: `rejected` (the AI Judge rejected this version; the owner uploads a new version as a fresh review), `attention` (analysis failed; `failure` explains why and the owner can upload again). On the fast track `judge_approved` goes straight to `scored`.

`judging`, `council_discuss` and `council_debate` are background AI steps: the API saves the status and starts the step asynchronously, and the app polls `GET /projects/{id}` until the status moves on. If a step fails, the status stays and `project.aiError` explains why; the owner calls `POST /projects/{id}/retry`. `project.verdict` holds the judge's decision (`approve` or `reject`, a summary, reasons and ratings), and `project.council` holds the plan, the three phases and the stances.

### AI Judge and AI Council rules

- The old three human stages are gone. The AI Judge and AI Council decide; reviewers have read-only access and may add or dismiss findings (a dismissal needs a reason). Every AI verdict, council phase and score is written to the audit log.
- AI Insights lists the issues. The owner then chooses to continue, or fixes things and uploads a new version (allowed from `awaiting_upload`, `insights`, `rejected` and `attention`).
- The AI Judge asks 2 to 4 questions (feasibility, value, validity, "does this already exist?", claim-versus-code conflicts). Once all are answered it approves or rejects.
- After approval the owner is asked whether to continue. The council is sized by rule from the project: a **fast** track (one small, clean file, nothing regulated) needs no council; a **standard** council is the four standing members plus specialists the findings call for; a **full** council seats all seven core members plus specialists, up to 12 seats. `council.plan` lists every seat with the reason it was called. The thresholds live in `SIZING` in `src/audit/council.ts`.
- Phase 1: each member speaks from their own area. Phase 2: the council asks the team its own questions, different from the judge's. Phase 3: members debate, take stances (`approve`, `conditional`, `against`) with ratings for the five criteria, and agree conditions to fix.
- Score = Σ (rating / 10 × weight), averaging each criterion across the council's stances (or the judge's ratings on the fast track). Weights: feasibility 25, value 25, real-world validity 20, privacy and security 15, ethics and compliance 15. Bands: 75+ `approved` (green), 50–74 `conditional` (amber), below 50 `not_approved` (red). The UI shows the band as a colour, not as accepted or rejected.
- Everything the team writes is masked before a model sees it. Each council phase is one Bedrock call.

### Error codes

`invalid_json`, `invalid_request`, `payload_too_large`, `unsupported_file_type`, `file_too_large`, `demo_user_required`, `unknown_demo_user`, `unauthorized`, `forbidden`, `not_found`, `answers_closed`, `not_ready`, `upload_not_allowed`, `too_many_findings`, `suggestion_running`, `too_many_suggestions`, `share_not_ready`, `not_waiting`, `project_limit`, `version_limit`, `rate_limited`.

`429 rate_limited` carries a `Retry-After` header (seconds). It is returned for too many changes per minute, too many submissions per day, or too many views of a public evidence page from one address. `409 project_limit` and `409 version_limit` mean the student has reached the cap on projects or on versions of one project.

## Starter routes (unchanged)

| Method | Path | Request | Success response |
| --- | --- | --- | --- |
| GET | `/health` | None | `{"status":"ok"}` |
| GET | `/items` | None | `{"items":[...]}` |
| POST | `/items` | `{"title":"1 to 160 characters"}` | `{"item":{"id":"...","title":"...","createdAt":"...","updatedAt":"..."}}` |
| GET | `/items/{id}` | None | `{"item":{...}}` |
| DELETE | `/items/{id}` | None | HTTP 204 with an empty body |

With Cognito enabled, items are scoped to the token's `sub`; without it, every caller shares a `public` partition.
