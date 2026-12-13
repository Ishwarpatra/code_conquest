# codeconquest web app

React + TypeScript + Vite frontend for codeconquest (verified proof of work for students), in the Nodal visual language (dark violet ground, purple/teal/amber accents, Inter Tight, triangle motif). It talks only to the API described in [`../docs/frontend-contract.md`](../docs/frontend-contract.md).

## Screens

- **Landing**: what the platform does, and sign-in: a demo role picker, or Cognito sign-up, email confirmation and sign-in.
- **Landing page** (signed out): a product page with the hero, how it works, a looping AI Judge scene, a looping AI Council scene (members talk, question the team, vote with triangles, and the score gauge fills), roles, a Demo section (a scripted tour, plus quick-start roles in demo mode), a short FAQ and a footer. The header has small **Demo** and **Sign in** buttons. Scenes only animate while on screen, and all motion stops with `prefers-reduced-motion`. Code is in `src/landing/`.
- **Sign in** (`#/signin`): its own page. Email and password with create account and confirm code in Cognito mode, or the demo role picker in demo mode.
- **Dashboard**: project teams see their projects and an upload box; reviewers and admins see everything. Projects waiting for you come first.
- **Project**: a progress tracker (Upload → AI Insights → AI Judge → AI Council → Score) and four tabs:
  - **AI Insights**: live analysis progress, then the summary, files analysed or skipped, and findings with severity, evidence and suggested fix. **Help me fix this** on a finding shows a short code edit (never applied). The owner is asked whether to continue to the AI Judge. Reviewers can dismiss findings (with a reason) or add their own.
  - **AI Judge**: an animated triangle robot at a desk. It types, searches, thinks, raises an eyebrow and reads out its questions, then shows APPROVED or REJECTED with reasons. After an approval the owner is asked whether to send it to the AI Council (or told it isn't needed).
  - **AI Council**: a triangle table with the seated triangle robots, each with a role prop. Phase 1 discussion, phase 2 the council's own questions to the team, phase 3 debate. Votes are triangles; the score is a triangle gauge that fills green, amber or red, with the issues to fix. "Who is seated, and why" explains the council's size.
  - **Report**: score and criterion breakdown, findings, Q&A, the judge's verdict, the council's stances and the audit log. Prints to PDF.
- **Admin**: roles for each person.

All the motion is decorative and switches off with `prefers-reduced-motion`.

Rejections and failed analyses show their reasons, with a re-upload box for the team. A failed background AI step shows a "Try again" button to the owner.

## Setup

Requirements: Node.js 20+ and pnpm 11.

```bash
cd web
pnpm install
cp .env.example .env.local
pnpm dev   # http://localhost:5173
```

For a fully local platform, run `pnpm dev:api` in the repository root first (see the root README). `web/` is its own pnpm workspace root, so installing it never touches the backend's lockfile.

## Environment variables

Read at build time and **bundled into public JavaScript**: only public identifiers belong here.

| Variable | Required | Value |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Always | `http://localhost:3000` locally, or the CDK `ApiUrl` output |
| `VITE_AUTH_ENABLED` | Always | `true` for the CDK default (Cognito); `false` only if the stack was explicitly deployed with `-c enableCognitoAuth=false` for a demo |
| `VITE_COGNITO_USER_POOL_ID` | When auth is on | CDK `CognitoUserPoolId` |
| `VITE_COGNITO_APP_CLIENT_ID` | When auth is on | CDK `CognitoAppClientId` |
| `VITE_AWS_REGION` | When auth is on | The stack's Region; must match the user pool ID prefix |
| `VITE_UPLOAD_URL` | No | Sends uploads here instead of the bucket address, for a proxy (e.g. `/upload`) |
| `VITE_COGNITO_ENDPOINT` | No | Cognito user-pool endpoint, for a proxy (e.g. `/cognito`) |

`VITE_API_BASE_URL`, `VITE_UPLOAD_URL` and `VITE_COGNITO_ENDPOINT` may be paths starting with `/`; they are read against the address the app is served from.

The app validates these on start and shows a setup screen listing any problem. It refuses to start if a `VITE_*` name looks like a secret. If the frontend's auth setting doesn't match the backend's mode (from `GET /config`), it says so.

## Sign-in

- **Demo mode** (`VITE_AUTH_ENABLED=false`, backend without Cognito): choose any of the fictional demo users on the landing page. The choice is kept per tab in `sessionStorage` and sent as `X-Demo-User`. Anyone can be anyone, so every screen shows a "Demo mode" warning. Use **Switch user** to change roles.
- **Cognito** (`true`): sign up, confirm the emailed code, sign in. AWS Amplify Auth uses SRP against the public app client (no client secret). The access token is sent as `Authorization: Bearer <token>` on every request and fetched per request, so refreshes are picked up. Tokens are kept in `sessionStorage`, so they're dropped when the tab closes. On first sign-in you set your display name; an admin sets your role (see the root README for making the first admin).

Switching or signing out remounts the app, so no data from the previous user stays on screen.

## CORS

The API **and the upload bucket** must allow the exact origin the app is served from (scheme, host and port). The backend default is `http://localhost:5173`, which `pnpm dev` uses; the dev server is pinned to that port. Use `http://localhost:5173`, not `http://127.0.0.1:5173`. For `pnpm preview` (port 4173) or a hosted site, deploy with `-c corsOrigins=http://localhost:5173,https://your-site.example`. A CORS failure shows as "Couldn't reach the API".

## Networks that block AWS addresses

Some school, office and provider networks can't reach `*.execute-api.<region>.amazonaws.com`, Cognito or S3 directly, which also shows as "Couldn't reach the API". On Amplify Hosting, add these rewrites (status `200`, a proxy) so every call goes through the site's own address, and build with `VITE_API_BASE_URL=/api`, `VITE_UPLOAD_URL=/upload`, `VITE_COGNITO_ENDPOINT=/cognito`:

| Source | Target |
| --- | --- |
| `/cognito` | `https://cognito-idp.<region>.amazonaws.com/` |
| `/api/<*>` | `<ApiUrl>/<*>` |
| `/cognito/<*>` | `https://cognito-idp.<region>.amazonaws.com/<*>` |
| `/upload/<*>` | `https://<UploadBucketName>.s3.<region>.amazonaws.com/<*>` |

Keep the exact `/cognito` rule first: Amplify sign-in posts to `/cognito` with no trailing slash, and without that rule Amplify Hosting redirects it to `/cognito/`, which the browser follows as a GET, so sign-up fails with "The server did not understand the operation that was requested." Uploads use presigned POST forms, which don't sign the host, so they work through the proxy. Requests through the proxy are same-origin, so CORS no longer applies to them.

## Scripts

```bash
pnpm dev         # http://localhost:5173
pnpm test        # API client, validation, and UI flows against the real backend handler
pnpm typecheck
pnpm build       # typecheck + production build into dist/
pnpm preview     # serve dist/ on http://localhost:4173
```

The flow tests import the backend from `../src/audit` and run it in memory; they're skipped if the root dependencies aren't installed. `dist/` is a static site with hash routing (`#/projects/<id>/report`), so it needs no rewrite rules. Amplify is only downloaded when auth is on.

## Layout

```
src/
  main.tsx            config, lazy Cognito, API client with identity headers
  App.tsx             config load, sign-in, session, routing
  api/                client (incl. direct S3 upload with progress), types, errors
  auth/               Cognito via Amplify, auth state
  session/            current user, demo identity
  pages/              Dashboard, Admin, Project and its tabs
  components/         landing, upload form, header, status pills, UI pieces
  router.ts           hash routes
  status.ts           status, band, severity labels; score preview
test/                 client, validation, and contract flow tests
```

## Accessibility

Labelled fields with inline errors; visible focus rings; skip link; keyboard-operable everything (native checkboxes, sliders and file input); live progress and score announcements; status shown in text, not colour alone; and the background animation stops for `prefers-reduced-motion`.
