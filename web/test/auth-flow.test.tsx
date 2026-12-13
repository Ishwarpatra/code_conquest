import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../src/api/client";
import type { PlatformConfig } from "../src/api/types";
import { App } from "../src/App";
import { AuthProvider, useAuth } from "../src/auth/AuthContext";
import { AuthScreen } from "../src/components/AuthScreen";
import { createFakeAuth } from "./fakeAuth";

const config: PlatformConfig = {
  authMode: "cognito",
  maxUploadBytes: 10_000_000,
  criteria: [],
  demoUsers: [],
};

function AuthProbe() {
  const auth = useAuth();
  return (
    <>
      {auth.state.status === "signedIn" ? (
        <>
          <p>Signed in as {auth.state.user.email}</p>
          <button type="button" onClick={() => void auth.signOut()}>Sign out</button>
        </>
      ) : null}
      <AuthScreen />
    </>
  );
}

function submitButton(): HTMLButtonElement {
  return document.querySelector<HTMLButtonElement>(".auth-card form button[type=submit]")!;
}

function renderAuthProbe() {
  const auth = createFakeAuth();
  const user = userEvent.setup();
  render(
    <AuthProvider service={auth.service}>
      <AuthProbe />
    </AuthProvider>,
  );
  return { auth, user };
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("Cognito auth flows", () => {
  it("signs up, confirms the email, and signs in", async () => {
    const { user } = renderAuthProbe();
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
    expect(await screen.findByText("Signed in as asha@example.com")).toBeInTheDocument();
  });

  it("resets a forgotten password with an emailed code, then signs in with the new one", async () => {
    const { auth, user } = renderAuthProbe();
    auth.addUser("mira@example.com", "OldPassw0rd", "sub-m");
    await screen.findByRole("heading", { name: "Sign in" });
    await user.type(screen.getByLabelText("Email"), "mira@example.com");
    await user.click(screen.getByRole("button", { name: "Forgot password?" }));

    expect(await screen.findByRole("heading", { name: "Reset your password" })).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("mira@example.com");
    expect(screen.queryByLabelText("Password", { selector: "input" })).not.toBeInTheDocument();
    await user.click(submitButton());

    expect(await screen.findByRole("heading", { name: "Choose a new password" })).toBeInTheDocument();
    expect(screen.getByText(/we sent a code to m\*\*\*@example.com/)).toBeInTheDocument();
    expect(screen.getByLabelText("Reset code")).toHaveFocus();

    await user.type(screen.getByLabelText("Reset code"), "000000");
    await user.type(screen.getByLabelText("New password", { selector: "input" }), "weak");
    await user.click(submitButton());
    expect(screen.getByText(/Password needs:/)).toBeInTheDocument();

    await user.clear(screen.getByLabelText("New password", { selector: "input" }));
    await user.type(screen.getByLabelText("New password", { selector: "input" }), "NewPassw0rd");
    await user.click(submitButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("That code is incorrect.");

    await user.clear(screen.getByLabelText("Reset code"));
    await user.type(screen.getByLabelText("Reset code"), "654321");
    await user.clear(screen.getByLabelText("New password", { selector: "input" }));
    await user.type(screen.getByLabelText("New password", { selector: "input" }), "NewPassw0rd");
    await user.click(submitButton());

    expect(await screen.findByText("Password changed. Sign in with your new password.")).toBeInTheDocument();
    expect(screen.getByLabelText("Password", { selector: "input" })).toHaveFocus();
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "NewPassw0rd");
    await user.click(submitButton());
    expect(await screen.findByText("Signed in as mira@example.com")).toBeInTheDocument();
  });

  it("goes back to sign in from the reset screens", async () => {
    const { user } = renderAuthProbe();
    await screen.findByRole("heading", { name: "Sign in" });
    await user.click(screen.getByRole("button", { name: "Forgot password?" }));
    await screen.findByRole("heading", { name: "Reset your password" });
    await user.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  });

  it("shows a clear message for a wrong password", async () => {
    const { auth, user } = renderAuthProbe();
    auth.addUser("ravi@example.com", "Corr3ctPass", "sub-r");
    await screen.findByRole("heading", { name: "Sign in" });
    await user.type(screen.getByLabelText("Email"), "ravi@example.com");
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "wrong");
    await user.click(submitButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect email or password.");
  });

  it("clears the previous identity on sign-out before another user signs in", async () => {
    const { auth, user } = renderAuthProbe();
    auth.addUser("one@example.com", "Passw0rd1", "u1");
    auth.addUser("two@example.com", "Passw0rd2", "u2");

    await screen.findByRole("heading", { name: "Sign in" });
    await user.type(screen.getByLabelText("Email"), "one@example.com");
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "Passw0rd1");
    await user.click(submitButton());
    expect(await screen.findByText("Signed in as one@example.com")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(screen.queryByText("Signed in as one@example.com")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();

    await user.clear(screen.getByLabelText("Email"));
    await user.clear(screen.getByLabelText("Password", { selector: "input" }));
    await user.type(screen.getByLabelText("Email"), "two@example.com");
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "Passw0rd2");
    await user.click(submitButton());
    expect(await screen.findByText("Signed in as two@example.com")).toBeInTheDocument();
    expect(screen.queryByText("Signed in as one@example.com")).not.toBeInTheDocument();
  });

  it("asks an unconfirmed user to confirm, and can resend the code", async () => {
    const { auth, user } = renderAuthProbe();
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

  it("returns to sign-in when the API rejects the signed-in user's token", async () => {
    const auth = createFakeAuth();
    auth.addUser("sam@example.com", "Passw0rd1", "s1");
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
      const path = new URL(String(input)).pathname;
      if (path === "/config") return Response.json(config);
      if (path === "/me") return Response.json({ message: "Unauthorized" }, { status: 401 });
      return Response.json({ error: "not_found" }, { status: 404 });
    });
    const api = createApiClient({
      baseUrl: "https://api.test",
      getHeaders: async (): Promise<Record<string, string>> => {
        const token = await auth.service.getAccessToken();
        const headers: Record<string, string> = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        return headers;
      },
      fetch,
    });
    const user = userEvent.setup();
    render(<App api={api} auth={auth.service} />);

    await user.click((await screen.findAllByRole("link", { name: "Sign in" }))[0]!);
    await screen.findByRole("heading", { name: "Sign in" });
    await user.type(screen.getByLabelText("Email"), "sam@example.com");
    await user.type(screen.getByLabelText("Password", { selector: "input" }), "Passw0rd1");
    await user.click(submitButton());

    expect(await screen.findByText("Your session ended. Sign in again to continue.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(fetch.mock.calls.some((call) => String(call[0]).endsWith("/me"))).toBe(true);
  });
});
