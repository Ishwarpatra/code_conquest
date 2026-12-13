import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../src/api/client";
import type { PlatformConfig, Project, PublicEvidence, UserProfile } from "../src/api/types";
import { App } from "../src/App";
import { disabledAuth } from "../src/auth/types";
import { ShareCard } from "../src/pages/project/ShareCard";
import { SessionProvider, type SessionValue } from "../src/session/Session";
import { demoIdentity } from "../src/session/demoIdentity";

const TOKEN = "proj-1.secretsecretsecret";

const evidence: PublicEvidence = {
  project: { name: "Demand forecast", studentName: "Asha Rao", claims: "Forecasts weekly demand.", version: 1, fileName: "forecast.ipynb", fileSize: 2048, fileSha256: "ab".repeat(32) },
  score: {
    total: 75,
    band: "approved",
    reviewers: 2,
    scoredAt: "2026-12-13T12:00:00.000Z",
    breakdown: [{ label: "Feasibility", weight: 25, rating: 8, points: 20 }],
  },
  signoffs: [{ stage: 1, stageTitle: "Fix", reviewerName: "Meera Iyer", reviewerTitle: "Domain owner", decision: "pass", at: "2026-12-13T10:00:00.000Z" }],
  ai: {
    analyser: "heuristic",
    summary: "A clear forecasting notebook.",
    strengths: ["Uses a hold-out set"],
    conflictsFound: 0,
    questionsAnswered: 2,
    questionsTotal: 2,
    findings: [{ title: "No random seed", severity: "low", category: "quality", status: "open", source: "ai" }],
  },
  sharedAt: "2026-12-13T12:30:00.000Z",
  notice: "The AI found and questioned; people decided.",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

beforeEach(() => {
  demoIdentity.set(null);
  window.history.replaceState(null, "", "/");
});

describe("public evidence page", () => {
  function clientWith(fetchImpl: typeof fetch) {
    return createApiClient({
      baseUrl: "https://api.test",
      // A signed-in identity exists, to prove the public call does not send it.
      getHeaders: async () => ({ "X-Demo-User": "demo-team-asha", Authorization: "Bearer should-not-be-sent" }),
      fetch: fetchImpl,
    });
  }

  it("opens without sign-in, shows the evidence and sends no identity", async () => {
    const calls: { url: string; headers: Headers }[] = [];
    const api = clientWith(async (input, init) => {
      const url = String(input);
      calls.push({ url, headers: new Headers(init?.headers) });
      return url.endsWith("/config") ? json(200, { authMode: "demo" }) : json(200, { evidence });
    });
    window.location.hash = `#/evidence/${encodeURIComponent(TOKEN)}`;
    render(<App api={api} auth={disabledAuth} />);

    expect(await screen.findByRole("heading", { level: 1, name: "Demand forecast" })).toBeInTheDocument();
    expect(screen.getByText(/By Asha Rao/)).toBeInTheDocument();
    expect(screen.getByText("75")).toBeInTheDocument();
    expect(screen.getByText("Meera Iyer")).toBeInTheDocument();
    expect(screen.getByText("ab".repeat(32))).toBeInTheDocument();
    // No role picker or sign-in screen stands in the way.
    expect(screen.queryByRole("heading", { name: "Choose a demo role" })).not.toBeInTheDocument();

    const evidenceCall = calls.find((c) => c.url.includes("/public/evidence/"));
    expect(evidenceCall?.url).toBe(`https://api.test/public/evidence/${encodeURIComponent(TOKEN)}`);
    expect(evidenceCall?.headers.get("x-demo-user")).toBeNull();
    expect(evidenceCall?.headers.get("authorization")).toBeNull();
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toContain("noindex");
  });

  it("explains a revoked or wrong link without revealing why", async () => {
    const api = clientWith(async (input) =>
      String(input).endsWith("/config") ? json(200, { authMode: "demo" }) : json(404, { error: "not_found", message: "This evidence page is not available." }),
    );
    window.location.hash = `#/evidence/${encodeURIComponent(TOKEN)}`;
    render(<App api={api} auth={disabledAuth} />);

    expect(await screen.findByText("This evidence page isn't available")).toBeInTheDocument();
    expect(screen.getByText(/switched the page off or replaced it/)).toBeInTheDocument();
  });
});

describe("student's share control", () => {
  const user: UserProfile = { id: "demo-team-asha", name: "Asha Rao", role: "team", title: "", stages: [] };
  const base = { id: "proj-1", name: "Demand forecast", ownerId: "demo-team-asha", version: 1, status: "scored" } as Project;

  function renderCard(initial: Project, api: { share: () => Promise<Project>; unshare: () => Promise<Project> }) {
    const onChange = vi.fn();
    const value: SessionValue = { api: api as never, config: {} as PlatformConfig, user, mode: "demo", setUser: () => {}, leave: () => {} };
    render(
      <SessionProvider value={value}>
        <ShareCard project={initial} onChange={onChange} />
      </SessionProvider>,
    );
    return { onChange };
  }

  it("is off until the student switches it on", async () => {
    const shared = { ...base, share: { token: TOKEN, version: 1, sharedAt: "2026-12-13T12:30:00.000Z" } } as Project;
    const share = vi.fn(async () => shared);
    const { onChange } = renderCard(base, { share, unshare: vi.fn() });

    expect(screen.queryByLabelText("Public evidence link")).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Create public evidence page" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(shared));
    expect(share).toHaveBeenCalledOnce();
  });

  it("shows the link when on and lets the student switch it off", async () => {
    const shared = { ...base, share: { token: TOKEN, version: 1, sharedAt: "2026-12-13T12:30:00.000Z" } } as Project;
    const unshare = vi.fn(async () => base);
    const { onChange } = renderCard(shared, { share: vi.fn(), unshare });

    const input = screen.getByLabelText("Public evidence link") as HTMLInputElement;
    expect(input.value).toContain(`#/evidence/${encodeURIComponent(TOKEN)}`);
    await userEvent.setup().click(screen.getByRole("button", { name: "Switch off" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(base));
    expect(unshare).toHaveBeenCalledOnce();
  });

  it("ignores a link left over from an older version", () => {
    const stale = { ...base, version: 2, share: { token: TOKEN, version: 1, sharedAt: "2026-12-13T12:30:00.000Z" } } as Project;
    renderCard(stale, { share: vi.fn(), unshare: vi.fn() });
    expect(screen.queryByLabelText("Public evidence link")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create public evidence page" })).toBeInTheDocument();
  });
});
