# Frontend integration contract

This repository does not implement the frontend. It provides a stable API contract and CDK outputs for a separate frontend project.

## Configuration values

After an owner-run CDK deployment, use the `ApiUrl` stack output as `VITE_API_BASE_URL` (or the equivalent in the frontend build system). If Cognito is enabled, also provide `CognitoUserPoolId` and `CognitoAppClientId` as public client configuration. These identifiers are not secrets. Never ship AWS access keys, secret keys, or other long-lived credentials to a browser.

The CORS allowlist defaults to `http://localhost:5173`. Pass an exact comma-separated list of approved origins using CDK context, for example `-c corsOrigins=http://localhost:5173,https://app.example.com`. Avoid `*` in production.

## Routes

| Method | Path | Request | Success response |
| --- | --- | --- | --- |
| GET | `/health` | None | `{"status":"ok"}` |
| GET | `/items` | None | `{"items":[...]}` |
| POST | `/items` | `{"title":"1 to 160 characters"}` | `{"item":{"id":"...","title":"...","createdAt":"...","updatedAt":"..."}}` |
| GET | `/items/{id}` | None | `{"item":{...}}` |
| DELETE | `/items/{id}` | None | HTTP 204 with an empty body |

Errors are returned as JSON with a stable `error` code. The API validates JSON and title length. A caller receives only records in its own DynamoDB partition when Cognito is enabled.

## Cognito mode

Authentication is disabled by default. Enable the Cognito user pool and API Gateway JWT authorizer by passing `-c enableCognitoAuth=true` to CDK. The API authorizer validates access tokens on all listed routes. Send the access token as `Authorization: Bearer <token>`.

The app client is a public client with SRP sign-in and no client secret. The frontend should use a maintained Cognito client library and should never embed an app-client secret. Configure sign-up confirmation and email delivery for the target account before using this outside a demo.

When authentication is disabled, every caller uses a shared `public` data partition. Do not treat that example mode as private storage.
