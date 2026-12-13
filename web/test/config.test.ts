import { describe, expect, it } from "vitest";
import { ConfigError, parseConfig } from "../src/config";
import { checkTitle } from "../src/validation";

function problems(env: Record<string, string>): string[] {
  try {
    parseConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error.problems;
    throw error;
  }
  return [];
}

const cognito = {
  VITE_COGNITO_USER_POOL_ID: "eu-west-2_AbC123",
  VITE_COGNITO_APP_CLIENT_ID: "1a2b3c4d5e6f7g8h9i0j",
  VITE_AWS_REGION: "eu-west-2",
};

describe("parseConfig", () => {
  it("reads public mode and trims a trailing slash from the API URL", () => {
    expect(parseConfig({ VITE_API_BASE_URL: "https://abc.execute-api.us-east-1.amazonaws.com/", VITE_AUTH_ENABLED: "false" })).toEqual({
      apiBaseUrl: "https://abc.execute-api.us-east-1.amazonaws.com",
      authEnabled: false,
    });
  });

  it("treats a missing VITE_AUTH_ENABLED as false, matching the backend default", () => {
    expect(parseConfig({ VITE_API_BASE_URL: "http://localhost:3000" }).authEnabled).toBe(false);
  });

  it("reads Cognito settings when auth is enabled", () => {
    expect(parseConfig({ VITE_API_BASE_URL: "https://api.test", VITE_AUTH_ENABLED: "TRUE", ...cognito })).toEqual({
      apiBaseUrl: "https://api.test",
      authEnabled: true,
      cognito: { userPoolId: "eu-west-2_AbC123", appClientId: "1a2b3c4d5e6f7g8h9i0j", region: "eu-west-2" },
    });
  });

  it("explains every missing or malformed value", () => {
    expect(problems({ VITE_AUTH_ENABLED: "yes" })).toEqual([
      expect.stringMatching(/VITE_API_BASE_URL/),
      expect.stringMatching(/"true" or "false"/),
    ]);
    expect(problems({ VITE_API_BASE_URL: "ftp://x" })).toHaveLength(1);
    expect(problems({ VITE_API_BASE_URL: "https://x.test", VITE_AUTH_ENABLED: "true" })).toHaveLength(3);
  });

  it("catches a Region that doesn't match the user pool", () => {
    expect(problems({ VITE_API_BASE_URL: "https://x.test", VITE_AUTH_ENABLED: "true", ...cognito, VITE_AWS_REGION: "us-east-1" })).toEqual([
      expect.stringMatching(/does not match/),
    ]);
  });

  it("refuses to start if a secret-looking value is configured", () => {
    for (const key of ["VITE_COGNITO_CLIENT_SECRET", "VITE_AWS_SECRET_ACCESS_KEY", "VITE_AWS_ACCESS_KEY_ID"]) {
      expect(problems({ VITE_API_BASE_URL: "https://x.test", [key]: "x" })).toEqual([expect.stringContaining(key)]);
    }
  });
});

describe("checkTitle", () => {
  it("matches the backend: trimmed length 1 to 160", () => {
    expect(checkTitle("a")).toEqual({ ok: true, value: "a" });
    expect(checkTitle(`  ${"x".repeat(160)}  `).ok).toBe(true);
    expect(checkTitle("x".repeat(161))).toMatchObject({ ok: false, message: expect.stringMatching(/Remove 1 character\./) });
    expect(checkTitle("   ")).toMatchObject({ ok: false, message: "Enter a title." });
  });
});
