import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../src/api/client";
import { App } from "../src/App";
import { disabledAuth } from "../src/auth/types";
import { demoIdentity } from "../src/session/demoIdentity";
import { createInMemoryAuditBackend, sampleFile } from "./auditTestBackend";

beforeEach(() => {
  demoIdentity.set(null);
  window.history.replaceState(null, "", "/");
});

describe("CodeConquest project flows", () => {
  async function setup({ applyAccept = true }: { applyAccept?: boolean } = {}) {
    const backend = await createInMemoryAuditBackend();
    vi.stubGlobal("XMLHttpRequest", backend.UploadXhr);
    const api = createApiClient({
      baseUrl: "https://api.test",
      getHeaders: async (): Promise<Record<string, string>> => {
        const id = demoIdentity.get();
        return id ? { "X-Demo-User": id } : {};
      },
      fetch: backend.fetch,
    });
    const user = userEvent.setup({ applyAccept });
    render(<App api={api} auth={disabledAuth} />);
    return { backend, user };
  }

  async function choose(user: ReturnType<typeof userEvent.setup>, name = "Asha Rao") {
    const switchUser = screen.queryByRole("button", { name: "Switch user" });
    if (switchUser) await user.click(switchUser);
    await user.click(await screen.findByRole("button", { name: new RegExp(name) }));
    await screen.findByRole("button", { name: "Switch user" });
  }

  async function fillProjectForm(user: ReturnType<typeof userEvent.setup>, name = "Credit limit scoring", fileName = "fixable-credit-scoring-v1.ipynb") {
    await user.type(screen.getByLabelText("Project name"), name);
    await user.type(screen.getByLabelText(/What does it do/), "Predicts repayment to set credit limits. Reported accuracy: 94%.");
    await user.upload(screen.getByLabelText("Project files"), sampleFile(fileName));
  }

  async function createAnalysedProject(user: ReturnType<typeof userEvent.setup>, name = "Credit limit scoring") {
    await fillProjectForm(user, name);
    await user.click(screen.getByRole("button", { name: "Upload and analyse" }));
    await screen.findByRole("heading", { level: 1, name }, { timeout: 5000 });
    return window.location.hash;
  }

  it("offers demo roles and starts with an empty project list", async () => {
    const { backend, user } = await setup();
    await user.click((await screen.findAllByRole("link", { name: "Sign in" }))[0]!);
    expect(await screen.findByRole("heading", { name: "Choose a demo role" })).toBeInTheDocument();
    expect(backend.calls.some((call) => call.path === "/projects")).toBe(false);

    await choose(user);
    expect(await screen.findByText("No projects yet. Submit your first one.")).toBeInTheDocument();
    expect(screen.getByText("Demo mode")).toBeInTheDocument();
  });

  it("validates required project fields before making an API request", async () => {
    const { backend, user } = await setup();
    await choose(user);
    await user.click(screen.getByRole("button", { name: "Upload and analyse" }));

    expect(screen.getByText("Give the project a name.")).toBeInTheDocument();
    expect(screen.getByText(/at least a sentence/)).toBeInTheDocument();
    expect(screen.getByText("Choose a file to upload.")).toBeInTheDocument();
    expect(backend.calls.filter((call) => call.method === "POST" && call.path === "/projects")).toHaveLength(0);
  });

  it("rejects an unsupported file before creating a project", async () => {
    const { backend, user } = await setup({ applyAccept: false });
    await choose(user);
    await user.type(screen.getByLabelText("Project name"), "Unsupported upload");
    await user.type(screen.getByLabelText(/What does it do/), "This is a long enough project description.");
    await user.upload(screen.getByLabelText("Project files"), new File(["bad"], "model.exe"));
    await user.click(screen.getByRole("button", { name: "Upload and analyse" }));

    expect(screen.getByText(/Upload a \.zip, \.tar\.gz, \.ipynb or a single source file/)).toBeInTheDocument();
    expect(backend.calls.filter((call) => call.method === "POST" && call.path === "/projects")).toHaveLength(0);
  });

  it("shows the API's conflict message when project creation fails", async () => {
    const { backend, user } = await setup();
    backend.respondOnce("POST", "/projects", () => Response.json({ error: "conflict" }, { status: 409 }));
    await choose(user);
    await fillProjectForm(user, "Conflict project");
    await user.click(screen.getByRole("button", { name: "Upload and analyse" }));

    expect(await screen.findByText("Someone else changed this project. Reload and try again.")).toBeInTheDocument();
  });

  it("analyses an uploaded notebook and shows the training-data finding", async () => {
    const { user } = await setup();
    await choose(user);
    await createAnalysedProject(user);

    expect(await screen.findByText("Accuracy is reported on the training data only")).toBeInTheDocument();
    // Nothing moves on until the owner chooses to continue.
    expect(screen.getByRole("heading", { name: "Continue to the AI Judge?" })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Yes, continue to the AI Judge" }));
    expect(await screen.findByRole("button", { name: "Submit answers" })).toBeInTheDocument();
    expect(screen.getAllByLabelText("Your answer")).toHaveLength(4);
  });

  it("keeps each demo team's projects separate", async () => {
    const { user } = await setup();
    await choose(user);
    await createAnalysedProject(user, "Asha's project");

    await choose(user, "Vikram Shah");
    expect(await screen.findByText("No projects yet. Submit your first one.")).toBeInTheDocument();
    expect(screen.queryByText("Asha's project")).not.toBeInTheDocument();
  });

  it("requires at least one answer before submitting to the AI Judge", async () => {
    const { user } = await setup();
    await choose(user);
    const projectHash = await createAnalysedProject(user);
    await user.click(await screen.findByRole("button", { name: "Yes, continue to the AI Judge" }));

    await user.click(await screen.findByRole("button", { name: "Submit answers" }));
    expect(screen.getByText("Answer at least one question.")).toBeInTheDocument();

    await user.type(screen.getAllByLabelText("Your answer")[0]!, "We will report hold-out accuracy.");
    await user.click(screen.getByRole("button", { name: "Submit answers" }));
    expect(await screen.findByText("We will report hold-out accuracy.", { selector: "blockquote" })).toBeInTheDocument();
    expect(screen.getAllByLabelText("Your answer")).toHaveLength(3);
    expect(window.location.hash).toContain(projectHash.split("/")[2]!);
  });

  it("requires a reason before a reviewer dismisses a finding", async () => {
    const { user } = await setup();
    await choose(user);
    const projectHash = await createAnalysedProject(user);

    await choose(user, "Meera Iyer");
    await act(async () => {
      window.location.hash = projectHash;
    });
    expect(await screen.findByText("Accuracy is reported on the training data only")).toBeInTheDocument();
    const finding = screen.getByText("Accuracy is reported on the training data only").closest("li");
    expect(finding).not.toBeNull();
    await user.click(within(finding!).getByRole("button", { name: "Dismiss…" }));
    await user.click(within(finding!).getByRole("button", { name: "Dismiss" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Say why this finding doesn't apply.");

    await user.type(screen.getByPlaceholderText("Why doesn't this apply?"), "Validated on a separate hold-out set.");
    await user.click(within(finding!).getByRole("button", { name: "Dismiss" }));
    expect(await screen.findByText(/Dismissed by Meera Iyer: Validated on a separate hold-out set/)).toBeInTheDocument();
  });

  it("retries a failed project-list request", async () => {
    const { backend, user } = await setup();
    backend.respondOnce("GET", "/projects", () => Response.json({ error: "http_503" }, { status: 503 }));
    await choose(user);

    expect(await screen.findByText("Couldn't load projects")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No projects yet. Submit your first one.")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load projects")).not.toBeInTheDocument();
  });

  it("shows a not-found state for a deep link to a missing project", async () => {
    const { user } = await setup();
    await choose(user);
    await act(async () => {
      window.location.hash = "#/projects/does-not-exist/insights";
    });
    expect(await screen.findByText("Project not found")).toBeInTheDocument();
  });

  it("keeps unanswered questions visible when an answer request fails", async () => {
    const { backend, user } = await setup();
    await choose(user);
    await createAnalysedProject(user);
    await user.click(await screen.findByRole("button", { name: "Yes, continue to the AI Judge" }));
    await user.type((await screen.findAllByLabelText("Your answer"))[0]!, "We will report hold-out accuracy.");
    backend.respondOnce("POST", /^\/projects\/[^/]+\/answers$/, () => Response.json({ error: "http_503" }, { status: 503 }));

    await user.click(screen.getByRole("button", { name: "Submit answers" }));
    expect(await screen.findByText(/The API had a problem \(HTTP 503\)/)).toBeInTheDocument();
    expect(screen.getAllByLabelText("Your answer")).toHaveLength(4);
  });
});
