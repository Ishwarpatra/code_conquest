/**
 * Contract tests: the UI driven against the REAL backend handler and
 * pipeline (../src/audit), in memory. They need the backend's dependencies
 * installed at the repo root (`pnpm install` there) and are skipped otherwise.
 */
import { act, render, screen, waitFor, within } from "@testing-library/react";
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

  it("runs the demo: upload → AI finding → answers → Stage 1 fixes, with teams kept apart", async () => {
    const { user } = await setup();
    expect(await screen.findByRole("heading", { name: "Choose a demo role" })).toBeInTheDocument();

    await become(user, "Asha Rao");
    // Validation before anything is sent.
    await user.click(screen.getByRole("button", { name: "Upload and analyse" }));
    expect(screen.getByText("Give the project a name.")).toBeInTheDocument();
    expect(screen.getByText("Choose a file to upload.")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Project name"), "Credit limit scoring");
    await user.type(screen.getByLabelText(/What does it do/), "Predicts repayment to set credit limits. Reported accuracy: 94%.");
    await user.upload(screen.getByLabelText("Project files"), sampleFile("fixable-credit-scoring-v1.ipynb"));
    await user.click(screen.getByRole("button", { name: "Upload and analyse" }));

    // The AI finds the deliberate weakness.
    expect(await screen.findByRole("heading", { level: 1, name: "Credit limit scoring" }, { timeout: 4000 })).toBeInTheDocument();
    expect(await screen.findByText("Accuracy is reported on the training data only", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText(/The AI Judge has 3 questions for you/)).toBeInTheDocument();

    // Answer the AI Judge.
    await user.click(screen.getByRole("link", { name: /AI Judge/ }));
    expect(await screen.findByText(/The description claims accuracy: 94%/, { selector: ".conflict p" })).toBeInTheDocument();
    for (const box of screen.getAllByLabelText("Your answer")) await user.type(box, "We will report hold-out accuracy.");
    await user.click(screen.getByRole("button", { name: "Submit answers" }));
    expect(await screen.findByText(/Stage 1 is open for reviewers/)).toBeInTheDocument();

    // Another team can't see it.
    await become(user, "Vikram Shah");
    expect(await screen.findByText("No projects yet. Submit your first one.")).toBeInTheDocument();
    expect(screen.queryByText("Credit limit scoring")).not.toBeInTheDocument();

    // The domain owner requests fixes from their queue.
    await become(user, "Meera Iyer");
    const queue = await screen.findByRole("region", { name: /Waiting for your decision/ });
    await user.click(await within(queue).findByRole("link", { name: /Credit limit scoring/ }));
    await user.type(await screen.findByLabelText("Fixes for the team (one per line)"), "Report accuracy on a held-out test set");
    await user.click(screen.getByRole("button", { name: "Request fixes" }));
    expect(await screen.findByText("Stage 1: fixes requested")).toBeInTheDocument();
    expect(screen.getAllByText(/Report accuracy on a held-out test set/).length).toBeGreaterThan(0);

    // A Stage 2 reviewer can't act yet.
    await become(user, "Priya Menon");
    await act(async () => {
      window.location.hash = window.location.hash || "#/";
    });
    expect(await screen.findByText("Nothing is waiting for you right now.")).toBeInTheDocument();
  });

  it("requires a reason before rejecting, and the report records decisions", async () => {
    const { user } = await setup();
    await become(user, "Asha Rao");
    await user.type(screen.getByLabelText("Project name"), "Demand forecast");
    await user.type(screen.getByLabelText(/What does it do/), "Weekly store demand forecast for supply planners.");
    await user.upload(screen.getByLabelText("Project files"), sampleFile("good-demand-forecast.ipynb"));
    await user.click(screen.getByRole("button", { name: "Upload and analyse" }));
    await user.click(await screen.findByRole("link", { name: /AI Judge/ }, { timeout: 4000 }));
    for (const box of await screen.findAllByLabelText("Your answer")) await user.type(box, "Answered.");
    await user.click(screen.getByRole("button", { name: "Submit answers" }));
    await screen.findByText(/Stage 1 is open/);
    const projectHash = window.location.hash.replace("/judge", "/review");

    for (const name of ["Meera Iyer", "Daniel Fernandes"]) {
      await become(user, name);
      await act(async () => {
        window.location.hash = projectHash;
      });
      for (const label of ["Does the code match the description?", "Is personal data protected?", "Are secrets kept out of the code?", "Is the business need clear?"]) {
        const checkbox = await screen.findByLabelText(label);
        if (!(checkbox as HTMLInputElement).checked) await user.click(checkbox);
      }
      await user.click(await screen.findByRole("button", { name: "Pass to Stage 2" }));
      expect((await screen.findAllByText("Passed")).length).toBeGreaterThan(0);
    }

    await become(user, "Priya Menon");
    await act(async () => {
      window.location.hash = projectHash;
    });
    await user.click(await screen.findByRole("button", { name: "Reject" }));
    expect(screen.getByText(/A rejection needs a written reason/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Comment \(required to reject\)/), "No consent record for the store data.");
    await user.click(screen.getByRole("button", { name: "Reject" }));
    expect(await screen.findByText("Stage 2: rejected")).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Report" }));
    const history = await screen.findByRole("region", { name: "Decision history" });
    await waitFor(() => expect(within(history).getAllByRole("row")).toHaveLength(4));
    expect(within(history).getByText("No consent record for the store data.")).toBeInTheDocument();
  });
});
