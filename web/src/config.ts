export interface CognitoConfig {
  userPoolId: string;
  appClientId: string;
  region: string;
}

export interface AppConfig {
  apiBaseUrl: string;
  authEnabled: boolean;
  cognito?: CognitoConfig;
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid frontend configuration:\n- ${problems.join("\n- ")}`);
    this.name = "ConfigError";
  }
}

type Env = Record<string, unknown>;

function read(env: Env, key: string): string {
  const value = env[key];
  return typeof value === "string" ? value.trim() : "";
}

const REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;
const USER_POOL_ID = /^([a-z]{2}(?:-[a-z]+)+-\d)_[0-9A-Za-z]+$/;
const APP_CLIENT_ID = /^[\w+]+$/;
// Anything that looks like a credential must never reach the browser bundle.
const SECRET_LIKE = /SECRET|ACCESS_KEY|PRIVATE_KEY|PASSWORD/i;

/**
 * Reads and validates VITE_* settings. Pure, so it can be tested with any
 * env object; main.tsx passes import.meta.env.
 */
export function parseConfig(env: Env): AppConfig {
  const problems: string[] = [];

  for (const key of Object.keys(env)) {
    if (key.startsWith("VITE_") && SECRET_LIKE.test(key)) {
      problems.push(
        `Remove ${key}. VITE_* values are bundled into public JavaScript, so credentials and secrets must never be set here.`,
      );
    }
  }

  const rawBase = read(env, "VITE_API_BASE_URL");
  let apiBaseUrl = "";
  if (!rawBase) {
    problems.push("Set VITE_API_BASE_URL to the ApiUrl output of the CDK stack.");
  } else {
    try {
      const url = new URL(rawBase);
      if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("protocol");
      if (url.search || url.hash) throw new Error("query");
      apiBaseUrl = url.toString().replace(/\/+$/, "");
    } catch {
      problems.push(`VITE_API_BASE_URL must be an http(s) URL without a query string (got "${rawBase}").`);
    }
  }

  const rawAuth = read(env, "VITE_AUTH_ENABLED").toLowerCase();
  let authEnabled = false;
  if (rawAuth === "true") authEnabled = true;
  else if (rawAuth !== "" && rawAuth !== "false") {
    problems.push(`VITE_AUTH_ENABLED must be "true" or "false" (got "${rawAuth}").`);
  }

  let cognito: CognitoConfig | undefined;
  if (authEnabled) {
    const userPoolId = read(env, "VITE_COGNITO_USER_POOL_ID");
    const appClientId = read(env, "VITE_COGNITO_APP_CLIENT_ID");
    const region = read(env, "VITE_AWS_REGION");

    if (!userPoolId) problems.push("Set VITE_COGNITO_USER_POOL_ID (CDK output CognitoUserPoolId).");
    else if (!USER_POOL_ID.test(userPoolId)) {
      problems.push(`VITE_COGNITO_USER_POOL_ID looks wrong; expected something like us-east-1_AbC123 (got "${userPoolId}").`);
    }

    if (!appClientId) problems.push("Set VITE_COGNITO_APP_CLIENT_ID (CDK output CognitoAppClientId).");
    else if (!APP_CLIENT_ID.test(appClientId)) {
      problems.push("VITE_COGNITO_APP_CLIENT_ID contains unexpected characters.");
    }

    if (!region) problems.push("Set VITE_AWS_REGION to the Region the stack was deployed to.");
    else if (!REGION.test(region)) problems.push(`VITE_AWS_REGION looks wrong (got "${region}").`);

    const poolRegion = USER_POOL_ID.exec(userPoolId)?.[1];
    if (poolRegion && REGION.test(region) && poolRegion !== region) {
      problems.push(`VITE_AWS_REGION (${region}) does not match the user pool's Region (${poolRegion}).`);
    }

    cognito = { userPoolId, appClientId, region };
  }

  if (problems.length > 0) throw new ConfigError(problems);
  return { apiBaseUrl, authEnabled, ...(cognito ? { cognito } : {}) };
}
