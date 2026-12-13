import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../src/api/client";
import { App } from "../src/App";
import { disabledAuth } from "../src/auth/types";
import { createFakeBackend } from "./fakeBackend";

function setup(seed: string[] = []) {
  const backend = createFakeBackend();
  backend.seed("public", seed);
  const api = createApiClient({ baseUrl: "https://api.test", getAccessToken: disabledAuth.getAccessToken, fetch: backend.fetch });
  const user = userEvent.setup();
  render(<App api={api} auth={disabledAuth} />);
  return { backend, user };
}

const list = () => screen.getByRole("region", { name: /^items/i });

beforeEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("Items screen (auth disabled)", () => {
  it("shows the shared-partition notice, a loading state, then the empty state", async () => {
    setup();
    expect(screen.getByText("Shared public demo")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: /loading items/i })).toBeInTheDocument();
    expect(await screen.findByText("No items yet")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /api online/i })).toBeInTheDocument();
  });

  it("validates the title before calling the API", async () => {
    const { backend, user } = setup();
    await screen.findByText("No items yet");

    await user.click(screen.getByRole("button", { name: "Add item" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a title.");
    expect(screen.getByLabelText("New item")).toHaveAttribute("aria-invalid", "true");

    await user.type(screen.getByLabelText("New item"), "x".repeat(161));
    await user.click(screen.getByRole("button", { name: "Add item" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/Remove 1 character/);

    expect(backend.calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });

  it("adds an item and announces success", async () => {
    const { backend, user } = setup();
    await screen.findByText("No items yet");

    await user.type(screen.getByLabelText("New item"), "  Reconcile March GST  ");
    await user.click(screen.getByRole("button", { name: "Add item" }));

    expect(await within(list()).findByRole("link", { name: /Reconcile March GST/ })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "" })).toHaveTextContent("Added “Reconcile March GST”.");
    expect(screen.getByLabelText("New item")).toHaveValue("");
    expect(backend.items()).toHaveLength(1);
  });

  it("shows the API's validation error when the server rejects a title", async () => {
    const { backend, user } = setup();
    await screen.findByText("No items yet");
    backend.respondOnce("POST", "/items", () => Response.json({ error: "title_must_be_1_to_160_characters" }, { status: 400 }));

    await user.type(screen.getByLabelText("New item"), "Fine locally");
    await user.click(screen.getByRole("button", { name: "Add item" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Titles must be between 1 and 160 characters.");
  });

  it("opens an item, fetching its latest copy", async () => {
    const { backend, user } = setup(["Alpha", "Beta"]);
    await user.click(await screen.findByRole("link", { name: /Beta/ }));

    const heading = await screen.findByRole("heading", { level: 2, name: "Beta" });
    expect(heading).toHaveFocus();
    expect(window.location.hash).toBe("#/items/id-2");
    expect(backend.calls.some((c) => c.method === "GET" && c.url.endsWith("/items/id-2"))).toBe(true);
    expect(screen.getByText("id-2")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("heading", { level: 2, name: "Beta" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Beta/ })).toHaveFocus();
  });

  it("deletes an item only after confirmation", async () => {
    const { backend, user } = setup(["Keep me", "Remove me"]);
    await screen.findByRole("link", { name: /Remove me/ });

    await user.click(screen.getByRole("button", { name: "Delete “Remove me”" }));
    const confirm = screen.getByRole("group", { name: /confirm delete of “Remove me”/i });
    expect(within(confirm).getByRole("button", { name: "Cancel" })).toHaveFocus();

    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(backend.items()).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "Delete “Remove me”" }));
    await user.click(within(screen.getByRole("group", { name: /confirm delete/i })).getByRole("button", { name: "Delete" }));

    expect(await screen.findByText("Deleted “Remove me”.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Remove me/ })).not.toBeInTheDocument();
    expect(backend.items().map((i) => i.title)).toEqual(["Keep me"]);
  });

  it("deletes from the detail view and closes it", async () => {
    const { user } = setup(["Only one"]);
    await user.click(await screen.findByRole("link", { name: /Only one/ }));
    const detail = await screen.findByRole("region", { name: "Only one" });

    await user.click(within(detail).getByRole("button", { name: "Delete" }));
    await user.click(within(screen.getByRole("group", { name: /confirm delete/i })).getByRole("button", { name: "Delete" }));

    expect(await screen.findByText("No items yet")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Only one" })).not.toBeInTheDocument();
    expect(window.location.hash).toBe("");
  });

  it("treats deleting an already-deleted item as done", async () => {
    const { backend, user } = setup(["Ghost"]);
    await screen.findByRole("link", { name: /Ghost/ });
    backend.respondOnce("DELETE", /^\/items\//, () => Response.json({ error: "not_found" }, { status: 404 }));

    await user.click(screen.getByRole("button", { name: "Delete “Ghost”" }));
    await user.click(within(screen.getByRole("group", { name: /confirm delete/i })).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("“Ghost” was already deleted.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Ghost/ })).not.toBeInTheDocument();
  });

  it("keeps the item and explains when a delete fails", async () => {
    const { backend, user } = setup(["Sticky"]);
    await screen.findByRole("link", { name: /Sticky/ });
    backend.respondOnce("DELETE", /^\/items\//, () => new Response("<h1>oops</h1>", { status: 503 }));

    await user.click(screen.getByRole("button", { name: "Delete “Sticky”" }));
    await user.click(within(screen.getByRole("group", { name: /confirm delete/i })).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/Couldn't delete “Sticky”\. The API had a problem \(HTTP 503\)/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Sticky/ })).toBeInTheDocument();
  });

  it("shows a load error with a working retry", async () => {
    const backend = createFakeBackend();
    backend.respondOnce("GET", "/items", () => new Response(null, { status: 500 }));
    backend.seed("public", ["Back again"]);
    const api = createApiClient({ baseUrl: "https://api.test", getAccessToken: async () => null, fetch: backend.fetch });
    const user = userEvent.setup();
    render(<App api={api} auth={disabledAuth} />);

    expect(await screen.findByText("Couldn't load your items")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: /Back again/ })).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load your items")).not.toBeInTheDocument();
  });

  it("shows a not-found state for a deep link to a missing item", async () => {
    window.history.replaceState(null, "", "/#/items/does-not-exist");
    setup(["Real"]);
    expect(await screen.findByRole("heading", { name: "Item not found" })).toBeInTheDocument();
  });
});
