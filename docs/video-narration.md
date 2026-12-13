# Narration for both videos

Read this aloud while you do the clicks in [video-scripts.md](video-scripts.md). It is written as normal speech, so say it your own way. Anything in *[brackets]* is something you do, not something you say.

Rules for yourself: speak slowly, pause on each screen for two seconds before you start talking about it, and say what you are doing as you click ("I'll upload the file now"). If the AI says something different from what is written here, describe what is actually on screen. Do not read out account IDs, keys or passwords.

---

## Video 1: the project (about 5 minutes)

**The problem (0:00 to 0:25)** *[landing page on the deployed address]*

"Students can do real work, but it's hard to show that in a way other people trust. A recruiter can't tell if a project is real, or if anyone competent has looked at it. This is codeconquest. It turns a student project into proof that a recruiter can check themselves."

**Submit the work (0:25 to 1:10)** *[sign in as the student, click Submit a project]*

"I'm signed in as a student. I'll submit a project: a credit scoring notebook. I give it a name, say what it does, and upload the file. In the description I've written that it reports ninety-four percent accuracy. That claim matters in a moment. The platform never runs my code. It only reads it, and it masks anything that looks like a secret or personal data before an AI model sees it."

*[upload, watch the progress bar]*

"Behind this bar is a workflow on AWS. I'll show it in the second video."

**What the AI found (1:10 to 2:30)** *[AI Insights tab, then AI Judge tab]*

"Here are the findings. Each one points to a file, explains the problem, and suggests a fix. These are suggestions, not a verdict. A mentor can override any of them."

*[open one finding]*

"Now the AI Judge. It noticed that my description claims ninety-four percent accuracy, and it is asking me to back that up. I'll answer its questions honestly."

*[answer the questions]*

**People decide (2:30 to 3:30)** *[switch to the private window, signed in as a mentor]*

"Now I'm a mentor in a second window. The project is waiting for my review. At stage one I could pass it, but I'll request fixes because the code has a problem."

*[click Request fixes, back to the student window, upload the second version]*

"The student fixes it and uploads a new version. The AI checks the new version, and the mentors review it again."

*[mentor passes stage one, accepts stage two, scores stage three]*

"There are three review stages, and a person makes every decision. The score is out of a hundred, and this one lands in the approved range."

**Share the proof (3:30 to 4:35)** *[student window, Report tab]*

"The student can now create a public evidence page. It is off by default, and only the student can switch it on."

*[click Create public evidence page, then Copy link, then open it in a private window]*

"This is what a recruiter sees, with no account and no login. The score and how it was reached, which mentors signed it off, what the AI found, and a fingerprint of the exact file that was reviewed. It does not show the source code, the mentors' private comments, or the student's answers."

*[in a terminal: certutil -hashfile on the file, point at the matching fingerprint]*

"The recruiter can ask the student for the file and check the fingerprint themselves. If it matches, it's the exact work the mentors reviewed."

*[back to the student, click Switch off, reload the recruiter's window]*

"And the student can take it back at any time. The link stops working immediately."

**Close (4:35 to 5:00)**

"So: the AI assists, mentors decide, and the proof is something anyone can check. It also masks real personal data, and everything in this demo is made-up sample data."

---

## Video 2: the AWS build (about 8 to 9 minutes)

*[Set the AWS Console region to Asia Pacific (Hyderabad) before you start. Do not open the account menu in the top right.]*

**The architecture (0:00 to 1:00)** *[the README on GitHub, scrolled to the diagram]*

"This is the architecture. A student uses the web app. Amazon Cognito signs them in. Their requests go through API Gateway to an AWS Lambda function, which stores everything in DynamoDB. When they upload a file, it goes straight to S3. S3 tells EventBridge, and EventBridge starts a Step Functions workflow. That workflow runs Lambda steps, and one of them calls Amazon Bedrock for the AI analysis. The result is written back to DynamoDB, and the student, the mentors and the recruiter all read it through the same API."

*[trace each arrow with the cursor; scroll to the AWS services table]*

**The stack as code (1:00 to 2:00)** *[VS Code: infra/lib/aws-starter-stack.ts]*

"All of this is defined as code with the AWS CDK, so the whole stack deploys with one command. Here's the Cognito user pool and its JWT authorizer. Here's the HTTP API. One route, the public evidence page, deliberately has no authorizer, because the unguessable link is its credential. Here's the upload bucket, which blocks public access and requires HTTPS. And here's the Bedrock permission, limited to invoking a model."

**One real request, end to end (2:00 to 6:00)** *[the deployed app on one side, console tabs ready]*

"Let me follow one upload through AWS."

*[upload a file in the app]*

"First, API Gateway. Every route needs a Cognito sign-in token, except the public config and the evidence page. Here's the code behind creating a project, which asks S3 for a signed upload link that only allows this exact file name and a size limit."

*[S3 console, the object]*

"The file has landed in S3."

*[EventBridge console, the rule]*

"This EventBridge rule watches for new objects in the upload folder, and starts the workflow."

*[Step Functions console, the execution]*

"And here's the workflow running: extract the files, mask secrets and personal data, AI Insights, and AI Judge. I can click any step and see what went in and what came out. If a step fails, it's retried twice, and then the project is marked for attention."

*[VS Code: pipeline.ts, then bedrock.ts]*

"Each step is a Lambda function. The extract step reads the archive in memory, with strict limits, and records a SHA-256 fingerprint of the file. The AI step calls Bedrock through the Converse API. It forces the model to answer with a fixed structure, so the result can be checked before it is used."

*[CloudWatch logs, DynamoDB items, Cognito users]*

"Here are this run's logs. Here's the project in DynamoDB, with its findings, questions, reviews and score. And here are the users in Cognito, including the admin group."

**The recruiter's request (6:00 to 7:30)** *[a private window with the evidence link; browser developer tools, Network tab]*

"Now the recruiter. This request has no Authorization header at all, and it still works, because it's the one public route."

*[show the 200 response, then the code in api.ts and evidence.ts]*

"The code looks the link up, and builds the response from a fixed list of fields. Code, comments and answers are simply not on that list, so they can't leak."

*[switch the page off in the app, repeat the request, show the 404]*

"When the student switches it off, the same request returns not found."

**Limits and safety (7:30 to 9:00)** *[API Gateway stage settings, DynamoDB limits table, limits.ts]*

"Finally, limits. API Gateway throttles the whole API, and sets tighter limits on the two routes that start an AI analysis, and on the public page. Inside the app, each user is limited to ten submissions a day, because each one costs a Bedrock call. Those counters live in a small DynamoDB table that deletes each count automatically when its time window ends. It does the job a cache like Redis would, without a server to pay for. Uploads are size-limited and deleted after thirty days, buckets are private, and the AI never has the power to approve anything. People do."
