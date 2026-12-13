import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlatformConfig } from "../src/api/types";
import { LandingPage } from "../src/landing/LandingPage";
import { SignInPage } from "../src/landing/SignInPage";
import { parseRoute } from "../src/router";

const config: PlatformConfig = {
  authMode: "demo",
  maxUploadBytes: 10_000_000,
  criteria: [],
  demoUsers: [
    { id: "u-asha", name: "Asha Rao", role: "team", title: "Data scientist" },
    { id: "u-meera", name: "Meera Iyer", role: "reviewer", title: "Reviewer" },
    { id: "u-sam", name: "Sam Admin", role: "admin", title: "Admin" },
  ],
};

beforeEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("landing page", () => {
  it("is a proper product page: hero, how it works, the animated judge and council, roles, demo, FAQ", () => {
    render(<LandingPage mode="demo" config={config} onPickDemo={() => {}} />);
    expect(screen.getByRole("heading", { level: 1, name: "Ship AI that has been checked." })).toBeInTheDocument();
    for (const name of [
      "Four steps from upload to a score.",
      "A judge that actually reads the code.",
      "A jury of specialists, sized to your project.",
      "One workflow, three kinds of people.",
      "Watch one project go through.",
      "What happens to your project.",
    ]) {
      expect(screen.getByRole("heading", { level: 2, name })).toBeInTheDocument();
    }
    // The two animated scenes.
    expect(screen.getByRole("img", { name: /sample case/i })).toBeInTheDocument();
    expect(screen.getByLabelText("Sample case file")).toBeInTheDocument();
    expect(screen.getByLabelText("The three phases")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Tour steps" })).toBeInTheDocument();
  });

  it("has a Demo button in the header and Sign in links that go to the sign-in route", () => {
    render(<LandingPage mode="demo" config={config} onPickDemo={() => {}} />);
    const banner = screen.getByRole("banner");
    expect(within(banner).getByRole("link", { name: "Demo" })).toHaveAttribute("href", "#demo");
    for (const link of screen.getAllByRole("link", { name: "Sign in" })) expect(link).toHaveAttribute("href", "#/signin");
  });

  it("lets a visitor try a demo role straight from the demo section (demo mode only)", async () => {
    const onPick = vi.fn();
    const user = userEvent.setup();
    const { unmount } = render(<LandingPage mode="demo" config={config} onPickDemo={onPick} />);
    await user.click(screen.getByRole("button", { name: /Try as Meera Iyer/ }));
    expect(onPick).toHaveBeenCalledWith("u-meera");
    unmount();

    render(<LandingPage mode="cognito" config={{ ...config, authMode: "cognito", demoUsers: [] }} />);
    expect(screen.queryByRole("button", { name: /Try as/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in or create an account" })).toHaveAttribute("href", "#/signin");
  });

  it("answers the common questions without leaving the page", async () => {
    const user = userEvent.setup();
    render(<LandingPage mode="demo" config={config} onPickDemo={() => {}} />);
    const q = screen.getByText("Does codeconquest run my code?");
    await user.click(q);
    expect(screen.getByText(/Files are read and analysed as text/)).toBeVisible();
  });

  it("the sign-in page shows the demo role picker in demo mode, with a way back", () => {
    render(<SignInPage mode="demo" config={config} onPickDemo={() => {}} />);
    expect(screen.getByRole("heading", { name: "Choose a demo role" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the site" })).toHaveAttribute("href", "#/");
  });

  it("routes #/signin", () => {
    expect(parseRoute("#/signin")).toEqual({ name: "signin" });
  });
});
