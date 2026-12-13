# AWS Code Quest: submission form draft

Paste these into the submission form. Fields marked **FILL IN** need something only you have. Delete this file from the repo if you'd rather not publish it.

## 1. GitHub repository URL

https://github.com/Ishwarpatra/code_conquest

Public, with README (setup, tech stack, AWS services, architecture diagram).

## 2. Project description

**Track:** students can do real work but cannot show it in a way others trust.

**Problem**
- A student can build something real, but a recruiter has only their word for it: a GitHub link or a CV line says nothing about whether the work was checked, or whether the claims match the code.
- Mentors rarely have time to read every file, and any sign-off they give lives in a chat message, not somewhere a recruiter can see.

**Idea**
- codeconquest is verified proof of work. A student uploads a project; Amazon Bedrock reads the actual files; an AI Judge compares the student's claims with what the code shows and asks questions; mentors sign it off in three review stages. The student then switches on a public evidence page that a recruiter opens with no account. AI assists, mentors decide: every AI finding is reviewable and can be overridden.

**Who it helps**
- Students: find and fix problems before anyone sees the work, then share a page that proves it.
- Mentors: an evidence-backed checklist and a score out of 100, instead of reading everything from scratch.
- Recruiters: a read-only page they can trust, with who signed it off, what the AI found, and a SHA-256 fingerprint of the exact file that was reviewed. No sign-up, and no source code exposed.

**Main features**
- Upload `.zip`, `.tar.gz`, `.ipynb` or source files straight to S3 with a short-lived, size-limited link.
- Safe extraction: uploaded code is never run; size, count and path limits stop zip bombs and path tricks.
- Secret and personal-data scan (keys, tokens, emails, phone, PAN, Aadhaar, cards) that masks values before any model sees them.
- AI Insights from Bedrock: structured findings with severity, evidence and fix, validated against a schema.
- AI Judge: lists conflicts between claims and findings and asks the student 2 or 3 questions.
- Three-stage mentor review (fix, accept or reject, scored review) with role-based access, no self-review and reasons required for rejections.
- Public evidence page: opt-in, revocable, allow-listed and masked; a new upload or switching it off stops the old link at once.
- Report with score breakdown, findings, Q&A, decision history and audit log, printable to PDF.

**AWS services used:** Amplify Hosting, S3, Cognito, API Gateway (HTTP API), Lambda, EventBridge, Step Functions, Bedrock, DynamoDB.

**AI tools used:** Claude Code (Anthropic) and GitHub Copilot's coding agent. Libraries and the starter template are listed in the README.

**Login for evaluation (FILL IN after deploying):**
- Deployed URL: https://codeconquest.d3muswh0m64h05.amplifyapp.com
- Judge account email: **FILL IN**
- Judge account password: **FILL IN** (create a throwaway account just for judges; never reuse a real password)
- Notes: use made-up details only. To try it yourself, sign up as a student, submit a file from `samples/` in the repository (start with `fixable-credit-scoring-v1.ipynb`, described as "Reported accuracy: 94%") and take it through the stages with mentor accounts. Once signed off, the student opens the Report tab and chooses "Create public evidence page"; that link works without signing in.
- To make judging quick, pre-create one finished project with the public evidence page switched on, and paste its link here: **FILL IN**

## 3. Project demo video (5 minutes, 10 at most)

**FILL IN**: unlisted YouTube link or Drive link set to "anyone with the link can view".

Suggested flow (matches the demo script in the README):
1. The problem in one sentence: students can do real work but cannot show it in a way others trust. Then sign in as a student.
2. Upload `fixable-credit-scoring-v1.ipynb`, claim 94% accuracy, watch progress.
3. AI Insights flags accuracy measured on training data; AI Judge points at the conflict with the 94% claim; answer its questions.
4. As a Stage 1 mentor, request fixes; as the student, upload `v2`.
5. Walk the three stages to a score and open the Report.
6. As the student, create the public evidence page and open it in a private window with no sign-in: score, sign-offs, findings, file fingerprint. Point out what is not there (code, comments, answers), then switch it off and reload to show the link dies.
7. Upload `unsafe-resume-screener.ipynb` to show secrets, personal data and a prompt-injection attempt caught and masked.

## 4. AWS demo video (10 minutes at most)

**FILL IN**: link, same sharing rule. **Hide your account ID and any keys on screen.**

Handbook structure, mapped to this project:
1. **Architecture diagram** (the one in the README) and a line on why each service is there.
2. **One real request followed through the services:** upload in the app, then in the console: S3 object under `uploads/`, EventBridge rule match, Step Functions execution with each step green, CloudWatch logs of the pipeline Lambda, Bedrock call in the Lambda code, the DynamoDB item with findings, and the Cognito user. Then the recruiter's request: the Amplify Hosting app serving the web app, and the `GET /public/evidence/{token}` route, which is the only API Gateway route with no authorizer.
3. **Code and console for each service.** Show `infra/lib/aws-starter-stack.ts` (the stack), `src/audit/bedrock.ts` (Converse call with forced tool use), `src/audit/pipeline.ts` (steps and the file hash), `src/audit/api.ts` (routes and role checks) and `src/audit/evidence.ts` (the allow-list for the public page).

Only services that appear working in the video count for the breadth score, so show each of the nine.

## 5. Deployed URL

https://codeconquest.d3muswh0m64h05.amplifyapp.com. Must work until the night of 16 December. Test it from a phone on mobile data after you submit.

## Final checklist (from the handbook)

- [x] Repository is public, with README and architecture diagram
- [x] No keys, passwords or `.env` files in the repository (checked all history; only AWS's published `EXAMPLE` keys inside a deliberate sample notebook)
- [x] Description in bullet points (above)
- [ ] Project demo video, 10 minutes at most, link opens in a private window
- [ ] AWS demo video shows services, backend code and flow, link opens in a private window
- [ ] Deployed URL works on another device
- [x] AI tools and libraries listed
- [ ] Submitted before 10:00 pm
- [ ] Services left running until the night of 16 December
