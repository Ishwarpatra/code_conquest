import { describe, expect, it } from "vitest";
import { ConfigError, parseConfig } from "../src/config";
import { checkDescription, checkProjectName, checkUpload } from "../src/validation";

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

  it("reads proxy paths against the site's own address", () => {
    const origin = "https://main.example.amplifyapp.com";
    expect(
      parseConfig(
        { VITE_API_BASE_URL: "/api/", VITE_UPLOAD_URL: "/upload", VITE_AUTH_ENABLED: "true", VITE_COGNITO_ENDPOINT: "/cognito", ...cognito },
        origin,
      ),
    ).toEqual({
      apiBaseUrl: `${origin}/api`,
      uploadUrl: `${origin}/upload`,
      authEnabled: true,
      cognito: { userPoolId: "eu-west-2_AbC123", appClientId: "1a2b3c4d5e6f7g8h9i0j", region: "eu-west-2", endpoint: `${origin}/cognito` },
    });
  });

  it("rejects a path when there is no address to read it against", () => {
    expect(problems({ VITE_API_BASE_URL: "/api" })).toEqual([expect.stringMatching(/VITE_API_BASE_URL/)]);
    expect(problems({ VITE_API_BASE_URL: "https://x.test", VITE_UPLOAD_URL: "ftp://x" })).toEqual([expect.stringMatching(/VITE_UPLOAD_URL/)]);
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

describe("submission validation", () => {
  it("checks the project name and that the description holds real claims", () => {
    expect(checkProjectName("  ")).toMatch(/name/);
    expect(checkProjectName("Credit scoring")).toBeNull();
    expect(checkDescription("Too short")).toMatch(/20\+ characters/);
    expect(checkDescription("Predicts repayment to set starting credit limits.")).toBeNull();
  });

  it("checks the upload's type and size before asking for a link", () => {
    const file = (name: string, size: number) => new File([new Uint8Array(size)], name);
    expect(checkUpload(null, 100)).toMatch(/Choose a file/);
    expect(checkUpload(file("model.exe", 10), 100)).toMatch(/\.zip/);
    expect(checkUpload(file("model.ipynb", 0), 100)).toMatch(/empty/);
    expect(checkUpload(file("big.zip", 3 * 1048576), 2 * 1048576)).toMatch(/limit is 2 MB/);
    expect(checkUpload(file("project.tar.gz", 10), 100)).toBeNull();
  });
});
