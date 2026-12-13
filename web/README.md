# Web frontend

A React + TypeScript + Vite frontend for the AWS Serverless Starter API, styled in the Nodal visual language (dark violet ground, purple/teal/amber accents, Inter Tight, triangle motif). It ships one generic **Items** screen: list, add, open and delete, with optional Cognito sign-up and sign-in.

The frontend only consumes the API described in [`../docs/frontend-contract.md`](../docs/frontend-contract.md). It does not change the backend, the CDK stack or any AWS resources, and it adds no hosting or deployment infrastructure.

## Setup

Requirements: Node.js 20+ and pnpm 11 (the same as the backend).

```bash
cd web
pnpm install
cp .env.example .env.local   # then fill in the values below
pnpm dev                     # http://localhost:5173
```

`web/` is its own pnpm workspace root, so installing it never touches the backend's lockfile.

## Environment variables

All values are read at build time from `.env.local` (or the shell) and **end up in public browser JavaScript**. Only public identifiers belong here.

| Variable | Required | Value |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Always | The CDK `ApiUrl` output, e.g. `https://abc123.execute-api.us-east-1.amazonaws.com` |
| `VITE_AUTH_ENABLED` | Always | `true` if the stack was deployed with `-c enableCognitoAuth=true`, otherwise `false` (an unset value counts as `false`) |
| `VITE_COGNITO_USER_POOL_ID` | When auth is on | The CDK `CognitoUserPoolId` output |
| `VITE_COGNITO_APP_CLIENT_ID` | When auth is on | The CDK `CognitoAppClientId` output |
| `VITE_AWS_REGION` | When auth is on | The Region the stack is in. It must match the user pool ID prefix |

The app validates these on start. If anything is missing or malformed it shows a setup screen listing each problem instead of a broken UI. It also refuses to start if any `VITE_*` variable name looks like a secret (`SECRET`, `ACCESS_KEY`, `PASSWORD`, `PRIVATE_KEY`). Never add AWS access keys or an app-client secret; the stack's app client is public and has no secret.

## CORS: the backend must allow your exact origin

The browser will block every request unless the API's CORS allowlist contains the **exact** origin the page is served from: scheme, host and port, no trailing slash. This frontend does not change backend CORS; set it when you deploy the stack.

- The backend default is `http://localhost:5173`, which is what `pnpm dev` uses. The dev server is pinned to that port (`strictPort`), so it fails loudly rather than moving to 5174. Open `http://localhost:5173`, not `http://127.0.0.1:5173`; they are different origins.
- `pnpm preview` serves on `http://localhost:4173`. Add it to the allowlist if you want to test the production build locally.
- For a hosted frontend, redeploy the stack with every origin you need, for example:

  ```bash
  pnpm cdk:deploy -c corsOrigins=http://localhost:5173,https://app.example.com
  ```

A CORS failure looks like a network error in the browser. The app reports it as "Couldn't reach the API… make sure the backend's CORS list includes this exact origin", and the header pill shows **API unreachable**.

## Local development, tests and build

```bash
pnpm dev         # Vite dev server on http://localhost:5173
pnpm test        # Vitest: API client, config, and UI flows (jsdom)
pnpm typecheck   # tsc --noEmit
pnpm build       # typecheck, then production build into dist/
pnpm preview     # serve dist/ on http://localhost:4173
```

`dist/` is a static site; hash-based routing (`#/items/<id>`) means no server rewrite rules are needed wherever you choose to host it. When `VITE_AUTH_ENABLED=false`, Amplify is never downloaded: it lives in a separate chunk that only loads when auth is on.

## Cognito configuration

1. Deploy the backend with Cognito enabled (an explicit, owner-run AWS action; see the root README):

   ```bash
   pnpm cdk:deploy -c enableCognitoAuth=true -c corsOrigins=http://localhost:5173
   ```

2. Copy the stack outputs into `web/.env.local`: `ApiUrl` → `VITE_API_BASE_URL`, `CognitoUserPoolId` → `VITE_COGNITO_USER_POOL_ID`, `CognitoAppClientId` → `VITE_COGNITO_APP_CLIENT_ID`, the stack's Region → `VITE_AWS_REGION`, and set `VITE_AUTH_ENABLED=true`.
3. Restart `pnpm dev`. You'll see the sign-in screen.
4. Choose **Create account**, enter an email and a password (8+ characters with an uppercase letter, a lowercase letter and a number, matching the pool's policy), then enter the emailed code and sign in.

How it works:

- Auth uses AWS Amplify Auth with SRP (`USER_SRP_AUTH`) against the public app client. There is no client secret anywhere.
- The Cognito **access token** goes on every API request, `/health` included, as `Authorization: Bearer <token>`. It's fetched per request, so Amplify's automatic refresh is always picked up.
- Tokens are kept in `sessionStorage`, not `localStorage`: they survive a reload but are dropped when the tab closes, so the long-lived refresh token isn't left on the device. Swap the storage in `src/auth/cognito.ts` if you need a different trade-off.
- Each user's data is isolated on the server by their token's `sub`. In the UI, the Items screen is keyed by user, so signing out or switching accounts drops the previous user's list and aborts their in-flight requests. Signing out also clears any open-item link from the URL.
- If the API rejects a token (HTTP 401), the app says the session has ended and offers **Sign in again**.
- Before using this outside a demo, configure Cognito email delivery for the account. The default Cognito sender has a low daily limit, so confirmation emails can stop arriving.
- The pool has `preventUserExistenceErrors` on, so a wrong email and a wrong password both show "Incorrect email or password."

With `VITE_AUTH_ENABLED=false` the app calls the API without a token and shows a notice that everyone shares one public data partition, so it is not private storage.

## Adapting to your domain

- `src/brand.ts`: app name, tagline, and the singular/plural noun used throughout the UI copy.
- `src/api/types.ts`: the `Item` model and `ItemsApi` interface; extend them alongside the backend model.
- `src/api/client.ts`: add new endpoints here so request logic stays out of components.
- `src/styles.css`: design tokens are CSS variables at the top of the file.

## Project layout

```
src/
  main.tsx              reads config, lazy-loads Cognito, mounts the app
  config.ts             VITE_* parsing and validation
  validation.ts         title, email, password and code rules (title rule mirrors the backend)
  api/client.ts         fetch wrapper: auth header, URL encoding, timeouts, error mapping
  api/errors.ts         ApiError and user-facing messages for each error code
  auth/cognito.ts       Amplify Auth implementation of the AuthService interface
  auth/AuthContext.tsx  auth state machine for React
  hooks/                item list state, open-item route, API health
  components/           screens and UI pieces
test/                   API client, config and flow tests, plus contract-faithful fakes
```

## Error handling

Every failure becomes an `ApiError` with a `status` (0 when no response arrived) and a `code`. The client reads the body as text first, so empty bodies (like the `204` from `DELETE`), HTML error pages from a proxy, and API Gateway's `{"message":"Unauthorized"}` are all handled without assuming JSON. Known codes from the contract (`title_must_be_1_to_160_characters`, `not_found`, `invalid_json`, `payload_too_large`, `method_not_allowed`) map to plain-language messages; anything else falls back to the HTTP status. Successful responses are shape-checked before use.

## Accessibility

Labelled fields with inline, announced errors; visible focus rings; a skip link; keyboard-only operation throughout (Escape closes the detail view and cancels a pending delete, and focus returns to the row you came from); two-step delete with focus on **Cancel**; live-region announcements for adds and deletes; touch-sized buttons; and the background animation stops for `prefers-reduced-motion`.
