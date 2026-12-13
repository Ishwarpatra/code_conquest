import { useEffect, type ReactNode } from "react";
import type { PlatformConfig } from "../api/types";
import { brand } from "../brand";
import { AuthScreen } from "../components/AuthScreen";
import { TriBot } from "../components/TriBot";
import { Logo } from "../components/ui";
import { DemoPicker } from "./DemoPicker";

/** The sign-in page: its own route (#/signin), reached from the landing page. */
export function SignInPage({
  mode,
  config,
  onPickDemo,
  notice,
  mismatch,
}: {
  mode: "demo" | "cognito";
  config: PlatformConfig;
  onPickDemo?: (id: string) => void;
  notice?: string | undefined;
  mismatch?: ReactNode;
}) {
  useEffect(() => {
    window.scrollTo?.(0, 0);
  }, []);
  return (
    <div className="lp signin">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="lp-header">
        <a className="brand" href="#/" aria-label={`${brand.appName} home`}>
          <Logo />
          <span>{brand.appName}</span>
        </a>
        <a className="btn btn-ghost btn-sm" href="#/">Back to the site</a>
      </header>
      <main id="main" tabIndex={-1} className="lp-main si-main">
        {mismatch}
        <div className="si-wrap">
          <div className="si-hello">
            <TriBot member="legal" mood="talk" size={78} />
            <p className="eyebrow">{brand.tagline}</p>
            <p className="si-line">{mode === "demo" ? "Pick a role to try codeconquest with sample data." : "Sign in to upload a project and see what the AI Judge says."}</p>
          </div>
          {mode === "cognito" ? <AuthScreen notice={notice} /> : <DemoPicker users={config.demoUsers} onPick={onPickDemo!} notice={notice} />}
        </div>
      </main>
    </div>
  );
}
