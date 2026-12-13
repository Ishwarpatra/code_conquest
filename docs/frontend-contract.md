# API contract (codeconquest)

The web app in `web/` uses only the routes below. Request and response bodies are JSON. Errors are JSON with a stable `error` code and, for the audit routes, a human-readable `message`:

```json
{ "error": "stage_not_open", "message": "Stage 1 is open, not Stage 2." }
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
| GET | `/config` | anyone | — | `{ authMode, maxUploadBytes, criteria, stages, demoUsers }` |
| GET | `/me` | signed in | — | `{ user }` |
| PUT | `/me` | signed in | `{ name, title? }` | `{ user }` |
| GET | `/users` | reviewer, admin | — | `{ users }` |
| PUT | `/users/{id}` | admin | `{ role?, title?, stages? }` | `{ user }` |
| GET | `/projects` | signed in | — | `{ projects: ProjectSummary[] }` (teams see only their own) |
| POST | `/projects` | team, admin | `{ name, description, fileName, fileSize }` | 201 `{ project, upload }` |
| GET | `/projects/{id}` | owner, reviewer, admin | — | `{ project }` |
| POST | `/projects/{id}/versions` | owner | `{ fileName, fileSize }` | 201 `{ project, upload }` |
| POST | `/projects/{id}/answers` | owner | `{ answers: [{ questionId, answer }] }` | `{ project }` |
| POST | `/projects/{id}/reviews` | assigned reviewer | `{ stage, decision, comment?, fixes?, checklist?, ratings? }` | 201 `{ project }` |
| POST | `/projects/{id}/findings` | reviewer, admin | `{ title, severity, category, file?, fix? }` | 201 `{ project }` |
| PATCH | `/projects/{id}/findings/{findingId}` | reviewer, admin | `{ status: "dismissed", reason }` or `{ status: "open" }` | `{ project }` |
| PUT | `/projects/{id}/assignments` | admin | `{ "1"?: [userId], "2"?: [...], "3"?: [...] }` | `{ project }` |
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

`awaiting_upload` → `analysing` → `questions` (AI Judge questions open) → `stage1` → `stage2` → `stage3` → `scored`

Side states: `fixes_needed` (Stage 1 asked for fixes; the owner uploads a new version and Stage 1 repeats), `rejected` (Stage 2 rejected; the owner may submit a new version as a fresh review), `attention` (analysis failed; `failure` explains why and the owner can upload again).

### Review rules

- A stage opens only after the one before it passes. Stage 1 opens once every AI Judge question for the current version is answered.
- Only reviewers assigned to the open stage can decide, once each per version. Reviewers can't review their own project.
- Every configured checklist item must be checked before a Stage 1 pass, Stage 2 acceptance, or Stage 3 score. Fixes and rejection decisions may record unchecked items as evidence of issues found.
- Stage 1: `pass`, or `fixes` with a list of fixes or a comment. Any `fixes` → `fixes_needed`.
- Stage 2: `accept`, or `reject` with a non-empty `comment` (`reason_required` otherwise). Any `reject` → `rejected`.
- Stage 3: `score` with `ratings` for every criterion as whole numbers 0–10.
- A project moves on only when every assigned reviewer has approved.
- Score = Σ (rating / 10 × weight), averaging each criterion across Stage 3 reviewers. Weights: feasibility 25, value 25, real-world validity 20, privacy and security 15, ethics and compliance 15. Bands: 75+ `approved`, 50–74 `conditional`, below 50 `not_approved`.

### Error codes

`invalid_json`, `invalid_request`, `payload_too_large`, `unsupported_file_type`, `file_too_large`, `demo_user_required`, `unknown_demo_user`, `unauthorized`, `forbidden`, `not_found`, `stage_not_open`, `already_reviewed`, `reason_required`, `answers_closed`, `upload_not_allowed`, `too_many_findings`, `share_not_ready`, `project_limit`, `version_limit`, `rate_limited`.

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
