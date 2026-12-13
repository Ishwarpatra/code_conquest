import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../src/api/client";
import { App } from "../src/App";
import { createFakeAuth } from "./fakeAuth";
import { createFakeBackend } from "./fakeBackend";

function setup() {
  const backend = createFakeBackend({ requireAuth: true });
  const auth = createFakeAuth();
  const api = createApiClient({
    baseUrl: "https://api.test",
    getAccessToken: () => auth.service.getAccessToken(),
    requireToken: true,
    fetch: backend.fetch,
  });
  const user = userEvent.setup();
  render(<App api={api} auth={auth.service} />);
  return { backend, auth, user };
}

/** The form's submit button (its label changes with the mode). */
function submitButton(): HTMLButtonElement {
  return document.querySelector<HTMLButtonElement>(".auth-card form button[type=submit]")!;
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("Cognito flows", () => {
  it("signs up, confirms the email, signs in and sees an empty list", async () => {
    const { backend, user } = setup();
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Create account", pressed: false }));
    await user.type(screen.getByLabelText("Email"), "asha@example.com");
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "weak");
    await user.click(submitButton());
    expect(screen.getByText(/Password needs: at least 8 characters, an uppercase letter, a number\./)).toBeInTheDocument();

    await user.clear(screen.getByLabelText("Password", { selector: "input" }));
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "Str0ngPass");
    await user.click(submitButton());

    expect(await screen.findByRole("heading", { name: "Confirm your email" })).toBeInTheDocument();
    expect(screen.getByText(/We sent a confirmation code to a\*\*\*@example.com/)).toBeInTheDocument();

    await user.type(screen.getByLabelText("Confirmation code"), "000000");
    await user.click(submitButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("That code is incorrect.");

    await user.clear(screen.getByLabelText("Confirmation code"));
    await user.type(screen.getByLabelText("Confirmation code"), "123456");
    await user.click(submitButton());

    expect(await screen.findByText("Email confirmed. Sign in to continue.")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("asha@example.com");
    expect(screen.getByLabelText("Password", { selector: "input" })).toHaveFocus();

    await user.type(screen.getByLabelText("Password", { selector: "input" }), "Str0ngPass");
    await user.click(submitButton());

    expect(await screen.findByText("No items yet")).toBeInTheDocument();
    expect(screen.queryByText("Shared public demo")).not.toBeInTheDocument();
    expect(screen.getByText("asha@example.com")).toBeInTheDocument();
    // Every API call, /health included, carried the bearer token.
    expect(backend.calls.length).toBeGreaterThanOrEqual(2);
    expect(backend.calls.some((c) => c.url.endsWith("/health"))).toBe(true);
    for (const call of backend.calls) expect(call.authorization).toBe("Bearer token-sub-1");
  });

  it("shows a clear message for a wrong password", async () => {
    const { auth, user } = setup();
    auth.addUser("ravi@example.com", "Corr3ctPass", "sub-r");
    await screen.findByRole("heading", { name: "Sign in" });
    await user.type(screen.getByLabelText("Email"), "ravi@example.com");
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "wrong");
    await user.click(submitButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect email or password.");
  });

  it("keeps each user's items isolated across sign-out and sign-in", async () => {
    const { backend, auth, user } = setup();
    auth.addUser("one@example.com", "Passw0rd1", "u1");
    auth.addUser("two@example.com", "Passw0rd2", "u2");
    backend.seed("u1", ["Private to one"]);
    backend.seed("u2", ["Private to two"]);

    await screen.findByRole("heading", { name: "Sign in" });
    await user.type(screen.getByLabelText("Email"), "one@example.com");
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "Passw0rd1");
    await user.click(submitButton());
    await user.click(await screen.findByRole("link", { name: /Private to one/ }));
    expect(window.location.hash).toBe("#/items/id-1");

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByText("Private to one")).not.toBeInTheDocument();
    expect(window.location.hash).toBe("");

    await user.type(screen.getByLabelText("Email"), "two@example.com");
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "Passw0rd2");
    await user.click(submitButton());
    expect(await screen.findByRole("link", { name: /Private to two/ })).toBeInTheDocument();
    expect(screen.queryByText("Private to one")).not.toBeInTheDocument();
  });

  it("asks an unconfirmed user to confirm, and can resend the code", async () => {
    const { auth, user } = setup();
    await auth.service.signUp("new@example.com", "Passw0rd1");
    await screen.findByRole("heading", { name: "Sign in" });
    await user.type(screen.getByLabelText("Email"), "new@example.com");
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "Passw0rd1");
    await user.click(submitButton());

    expect(await screen.findByRole("heading", { name: "Confirm your email" })).toBeInTheDocument();
    expect(screen.getByLabelText("Confirmation code")).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Send a new code" }));
    expect(await screen.findByText("A new code is on its way to new@example.com.")).toBeInTheDocument();
  });

  it("sends the user back to sign-in when the API rejects their token", async () => {
    const { backend, auth, user } = setup();
    auth.addUser("sam@example.com", "Passw0rd1", "s1");
    await screen.findByRole("heading", { name: "Sign in" });
    backend.respondOnce("GET", "/items", () => Response.json({ message: "Unauthorized" }, { status: 401 }));

    await user.type(screen.getByLabelText("Email"), "sam@example.com");
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "Passw0rd1");
    await user.click(submitButton());

    expect(await screen.findByText("Your session has ended")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Sign in again" })[0]!);
    expect(await screen.findByText("Your session ended. Sign in again to continue.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  });
});
