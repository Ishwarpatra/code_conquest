# Video scripts

Two videos for the submission form. Delete this file from the repo if you'd rather not publish it.

Rules from the handbook: the project video is about 5 minutes (10 at most); the AWS video is 10 minutes at most and must show the services, how the backend calls them, the flow from request to result, **code and the AWS console**. Upload as unlisted YouTube or Drive "anyone with the link", and open each link in a private window first.

## How to record: live screen capture, not slides

Both videos are **real screen recordings** of the real app and the real AWS console, with you talking over them. No PowerPoint, no title cards, no still images. The tables below are a *run sheet* (what to click and what to say), not slides.

- **Recorder:** OBS Studio (free) is the most reliable: one "Display Capture" source, your microphone, 1080p, 30 fps. Windows' built-in option works too: Snipping Tool's screen recorder (`Win`+`Shift`+`R`), or Xbox Game Bar (`Win`+`G`) for a single app window.
- **Cursor:** make it visible. In Windows Settings, Accessibility, Mouse pointer, increase the size. Move slowly and pause on what you are talking about.
- **Real actions, real waits:** click through the real thing. When something takes a while (analysis, a deploy), keep recording, say "this takes about a minute", and trim the dead air afterwards. Cutting waits is fine; faking results is not.
- **One take per section** is easier than one long take. Record each row group separately and join them with plain cuts. A simple editor like Clipchamp (built into Windows 11) is enough. Do not add transitions or text overlays.
- **Narrate as you go**, in your own words. The "Say" column is a prompt, not a script to read out.
- **The architecture diagram is not a slide.** Show it live: open the README on GitHub, scroll to the diagram, and trace the flow with your cursor.
- **Mistakes:** if a click goes wrong, say what happened and carry on. Judges prefer a real, slightly rough run to a polished fake one.

## Before you record (both videos)

- Use made-up data only: the notebooks in `samples/`. No real names, emails or payment details.
- Create the accounts first: one **student**, one **mentor** with stages 1, 2 and 3 set on the Admin page, and yourself as **admin**. Every stage needs a mentor assigned *before* the student submits.
- Make one **finished project with the evidence page switched on** before recording. Bedrock analysis takes a while, so you can cut to it instead of waiting.
- Use two windows: the student in a normal window, the mentor in a private one. This avoids signing in and out on camera.
- Rehearse once with real Bedrock. The local demo uses rule-based findings, so the model's wording will differ from the narration below. Describe whatever it actually finds.
- **Hide the account ID.** Do not open the AWS Console account menu (top right) on camera, and don't show access keys or the Cognito app client's settings pages that list secrets (this app has no client secret, but check).
- 1080p, close other tabs and notifications, zoom the browser to 125% so the code is readable.

---

## Video 1: Project demo (aim for 5:00, max 10)

Show the **deployed URL**, not localhost. This is one live screen recording of the app being used, start to finish.

| Time | On screen | Say |
| --- | --- | --- |
| 0:00 | Landing page | "Students can do real work but can't show it in a way others trust. codeconquest turns a project into proof a recruiter can check." |
| 0:25 | Student: **Submit a project** with `fixable-credit-scoring-v1.ipynb`, description "Reported accuracy: 94%" | "I upload the work and say what it does. The code is read, never run." Show the progress bar. |
| 1:10 | AI Insights tab | Open the top finding and its file reference and fix. "Every finding has evidence and a suggested fix, and nothing is final." |
| 1:50 | AI Judge tab | Show the conflict with the 94% claim, then answer the questions. "It questions me where my claim and my code disagree." |
| 2:30 | Mentor window: Stage 1 **Request fixes**, then the student uploads `v2` | "A mentor asks for a fix. I fix it and upload a new version." (Cut the wait.) |
| 3:00 | Mentor passes Stage 1, accepts Stage 2, scores Stage 3 | "Three human stages. Mentors decide; the AI only assists." Show the score, e.g. 75/100 Approved. |
| 3:30 | Student: Report tab, **Create public evidence page**, copy link | "Once it's signed off, I can share a page. It's off until I switch it on." |
| 3:50 | Open the link in a **private window** (or on a phone on mobile data) | "A recruiter needs no account. They see the score, who signed it off, what the AI found, and a fingerprint of the exact file." Scroll the page. |
| 4:15 | Terminal: `certutil -hashfile fixable-credit-scoring-v2.ipynb SHA256` | "They can hash the file I give them. It matches, so it's the work the mentors reviewed." |
| 4:35 | Back as student: **Switch off**, reload the recruiter's page | "I can revoke it at any time and the link dies immediately." |
| 4:50 | Optional, if time: `unsafe-resume-screener.ipynb` | "It also catches exposed keys and personal data and masks them before any model sees them." |
| 5:00 | Landing page | "AI assists, mentors decide, and the proof is something anyone can check." |

Point out what is **not** on the evidence page (source code, mentor comments, my answers). That is a trust feature.

---

## Video 2: AWS demo (aim for 8:30, max 10)

Order from the handbook: architecture diagram, then one real request followed through the services, then code and console for each. Every service has to appear *working* to count, so show all nine.

### 0:00 Architecture (1:00)
Record this live in the browser: open the repository's README on GitHub and scroll to the rendered diagram (the same diagram is in [architecture.md](../architecture.md)). Trace the flow with your cursor, left to right: CloudFront, Cognito, API Gateway, Lambda, S3, EventBridge, Step Functions, Bedrock, DynamoDB. One sentence per service on *why it is there*. Also scroll past the "AWS services" table so judges see the list.

### 1:00 The stack as code (1:00)
Open [infra/lib/aws-starter-stack.ts](../infra/lib/aws-starter-stack.ts):

- `UserPool` at line 250 and `HttpUserPoolAuthorizer` at 275: sign-in and JWT checks.
- `HttpApi` at 280. Then line 324: `/public/evidence/{token}` is registered **without** the authorizer, on purpose.
- `UploadBucket` at 113: block public access, TLS only, 30-day lifecycle.
- `AuditTable` at 100: DynamoDB, on demand.
- `UploadCreatedRule` at 203 and `AnalysisPipeline` at 193: EventBridge starts Step Functions.
- `AnalysisPipelineFn` at 136, and the `bedrock:InvokeModel` permission at 158.
- `WebDistribution` at 67 with an origin access control at 74: CloudFront in front of a private bucket.

### 2:00 One real request, end to end (4:30)
Upload a file as the student in the app, then follow it in the console. Keep the console tab for each service open beforehand.

1. **API Gateway** console, Routes: every route shows the JWT authorizer except `/config` and `/public/evidence/{token}`. Code: `POST /projects` in [src/audit/api.ts](../src/audit/api.ts), which calls `createUpload` in [src/audit/storage.ts](../src/audit/storage.ts) line 49 to sign a size-limited upload link.
2. **S3**: the object under `uploads/<id>/v1/`.
3. **EventBridge**: the `UploadCreatedRule` rule and its Step Functions target.
4. **Step Functions**: the execution graph, each step green: Start, Extract, Mask secrets and personal data, AI Insights, AI Judge. Click a step to show its input and output.
5. **Lambda code**, in [src/audit/pipeline.ts](../src/audit/pipeline.ts): `extract` at line 68 (and the SHA-256 at 72), `scan` at 87, `analyse` at 124, `judge` at 147. Then [src/audit/bedrock.ts](../src/audit/bedrock.ts) line 159: the `ConverseCommand` with a forced tool call at line 163, so the model returns schema-checked JSON.
6. **CloudWatch**: the pipeline function's log group, with one line from this run.
7. **DynamoDB**: Explore items on the audit table, open the project item: findings, questions, reviews, score.
8. **Cognito**: the user pool, the student and mentor users, and the `admin` group.

### 6:30 The recruiter's request (2:00)
1. **CloudFront** console: the distribution, and the origin pointing at the private S3 web bucket (access via origin access control, no public access).
2. Open the evidence link in a private window. In the browser's Network tab, show `GET /public/evidence/<token>` returning 200 with **no** `Authorization` header.
3. Code: the handler at [src/audit/api.ts](../src/audit/api.ts) line 150, then `buildEvidence` in [src/audit/evidence.ts](../src/audit/evidence.ts) line 65. "Every field here is copied on purpose. Code, comments and answers are not in the list."
4. Show the JSON response, then switch the page off and show the same request return 404.

### 8:30 Safety and cost (1:00)
Say, with the stack file or console on screen: private buckets with TLS only, least-privilege IAM (uploads are write-only, key-limited), uploads auto-delete after 30 days, DynamoDB on demand, reserved Lambda concurrency, cheapest CloudFront price class, no Aurora and no NAT gateway.

---

## What the form needs from you

- Both video links, opened in a private window first.
- The deployed URL (the `WebUrl` stack output), tested on a phone on mobile data.
- A judge login, and optionally the link to your pre-made evidence page, in the description.
- The AI tools used: Claude Code and GitHub Copilot's coding agent.
