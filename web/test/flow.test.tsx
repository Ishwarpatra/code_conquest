/**
 * Contract tests: the UI driven against the REAL backend handler and
 * pipeline (../src/audit), in memory. They need the backend's dependencies
 * installed at the repo root (`pnpm install` there) and are skipped otherwise.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../src/api/client";
import { App } from "../src/App";
import { disabledAuth } from "../src/auth/types";
import { demoIdentity } from "../src/session/demoIdentity";
import { createInMemoryAuditBackend, sampleFile } from "./auditTestBackend";

beforeEach(() => {
  demoIdentity.set(null);
  window.history.replaceState(null, "", "/");
});

describe("codeconquest flows against the real backend", () => {
  async function setup() {
    const be = await createInMemoryAuditBackend();
    (globalThis as unknown as { XMLHttpRequest: unknown }).XMLHttpRequest = be.UploadXhr;
    const api = createApiClient({
      baseUrl: "https://api.test",
      getHeaders: async (): Promise<Record<string, string>> => {
        const id = demoIdentity.get();
        return id ? { "X-Demo-User": id } : {};
      },
      fetch: be.fetch,
    });
    const user = userEvent.setup();
    render(<App api={api} auth={disabledAuth} />);
    return { user };
  }

  async function become(user: ReturnType<typeof userEvent.setup>, name: string) {
    const switchBtn = screen.queryByRole("button", { name: "Switch user" });
    if (switchBtn) await user.click(switchBtn);
    await user.click(await screen.findByRole("button", { name: new RegExp(name) }));
    await screen.findByRole("button", { name: "Switch user" });
  }

  const ANSWER = "We will report hold-out accuracy and monitor drift every month.";

  async function answerJudge(user: ReturnType<typeof userEvent.setup>) {
    for (const box of await screen.findAllByLabelText("Your answer")) await user.type(box, ANSWER);
    await user.click(screen.getByRole("button", { name: "Submit answers" }));
  }

  it("runs the demo: upload → AI Insights and fix help → judge rejects → new version → judge approves → council → score", async () => {
    const { user } = await setup();
    // The public landing page comes first; Sign in leads to the role picker.
    expect(await screen.findByRole("heading", { level: 1, name: "Ship AI that has been checked." })).toBeInTheDocument();
    await user.click(screen.getAllByRole("link", { name: "Sign in" })[0]!);
    expect(await screen.findByRole("heading", { name: "Choose a demo role" })).toBeInTheDocument();

    await become(user, "Asha Rao");
    // Validation before anything is sent.
    await user.click(screen.getByRole("button", { name: "Upload and analyse" }));
    expect(screen.getByText("Give the project a name.")).toBeInTheDocument();
    expect(screen.getByText("Choose a file to upload.")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Project name"), "Credit limit scoring");
    await user.type(screen.getByLabelText(/What does it do/), "Predicts repayment to set credit limits. Reported accuracy: 94%.");
    // This run is about the AI steps, so the optional human review is switched off.
    await user.click(screen.getByRole("checkbox", { name: /Ask a human reviewer/ }));
    await user.upload(screen.getByLabelText("Project files"), sampleFile("fixable-credit-scoring-v1.ipynb"));
    await user.click(screen.getByRole("button", { name: "Upload and analyse" }));

    // AI Insights finds the deliberate weakness, and can show a short fix for it.
    expect(await screen.findByRole("heading", { level: 1, name: "Credit limit scoring" }, { timeout: 4000 })).toBeInTheDocument();
    const finding = (await screen.findByText("Accuracy is reported on the training data only", {}, { timeout: 4000 })).closest("li")!;
    await user.click(within(finding).getByRole("button", { name: "Help me fix this" }));
    expect(await within(finding).findByText(/train_test_split/)).toBeInTheDocument();
    expect(within(finding).getByText(/Nothing was changed or run/)).toBeInTheDocument();

    // The AI Judge only starts once the owner chooses to continue.
    expect(screen.getByRole("heading", { name: "Continue to the AI Judge?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Yes, continue to the AI Judge" }));
    expect(await screen.findByText(/The description claims accuracy: 94%/, { selector: ".conflict p" })).toBeInTheDocument();
    await answerJudge(user);

    // The judge rejects the unfixed version, with reasons.
    expect(await screen.findByRole("heading", { name: "REJECTED" })).toBeInTheDocument();
    expect(screen.getAllByText(/Accuracy is reported on the training data only/).length).toBeGreaterThan(0);

    // Another team can't see it.
    await become(user, "Vikram Shah");
    expect(await screen.findByText("No projects yet. Submit your first one.")).toBeInTheDocument();
    expect(screen.queryByText("Credit limit scoring")).not.toBeInTheDocument();

    // Back as the owner: upload the fix.
    await become(user, "Asha Rao");
    await user.click(await screen.findByRole("link", { name: /Credit limit scoring/ }));
    await user.click(await screen.findByRole("link", { name: /AI Judge/ }));
    await user.upload(await screen.findByLabelText("Project files"), sampleFile("fixable-credit-scoring-v2.ipynb"));
    await user.click(screen.getByRole("button", { name: "Upload new version" }));
    await user.click(await screen.findByRole("link", { name: /AI Insights/ }, { timeout: 4000 }));
    await user.click(await screen.findByRole("button", { name: "Yes, continue to the AI Judge" }, { timeout: 4000 }));
    await answerJudge(user);

    // Approved: the owner chooses whether to go on. Credit scoring needs a real council.
    expect(await screen.findByRole("heading", { name: "APPROVED" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Send it to the AI Council?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Yes, send it to the AI Council" }));

    // Phase 1 has run; the council asks its own questions.
    expect(await screen.findByRole("heading", { name: "The council's questions for the team" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Council phases" })).toBeInTheDocument();
    for (const box of screen.getAllByLabelText("Your answer")) await user.type(box, "We have a documented process for that.");
    await user.click(screen.getByRole("button", { name: "Send answers to the council" }));

    // Debate done: a score as a coloured triangle, and what to fix. Never "accepted" or "rejected".
    expect(await screen.findByRole("img", { name: /Approval score: \d+ out of 100/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Goes through|Needs more work/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Where each member landed" })).toBeInTheDocument();

    // The report holds the verdict and the council.
    await user.click(screen.getByRole("link", { name: "Report" }));
    expect(await screen.findByRole("heading", { name: "AI Judge verdict" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "AI Council" })).toBeInTheDocument();
  }, 40_000);

  it("takes the fast track for a small clean project, and lets the owner convene a council anyway", async () => {
    const { user } = await setup();
    await become(user, "Asha Rao");
    await user.type(screen.getByLabelText("Project name"), "Demand forecast");
    await user.type(screen.getByLabelText(/What does it do/), "Weekly store demand forecast for supply planners.");
    await user.upload(screen.getByLabelText("Project files"), sampleFile("good-demand-forecast.ipynb"));
    await user.click(screen.getByRole("button", { name: "Upload and analyse" }));
    await user.click(await screen.findByRole("button", { name: "Yes, continue to the AI Judge" }, { timeout: 4000 }));
    await answerJudge(user);

    expect(await screen.findByRole("heading", { name: "APPROVED" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "The AI Council isn't needed for this one" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Convene the council anyway" }));
    expect(await screen.findByRole("heading", { name: "The council's questions for the team" })).toBeInTheDocument();
    expect(screen.getByText("Who is seated, and why")).toBeInTheDocument();
  }, 20_000);
});
