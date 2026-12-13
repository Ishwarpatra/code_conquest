import { useState } from "react";
import type { ItemsApi } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { brand } from "../brand";
import { useHealth } from "../hooks/useHealth";
import { Logo } from "./ui";

export function Header({ api }: { api: ItemsApi }) {
  const { state, signOut } = useAuth();
  const canCallApi = state.status === "signedIn" || state.status === "disabled";
  const [signingOut, setSigningOut] = useState(false);

  return (
    <header className="topbar">
      <a className="brand" href="#" aria-label={`${brand.appName} home`}>
        <Logo />
        <span>{brand.appName}</span>
      </a>
      <div className="topbar-right">
        {canCallApi ? <HealthPill key={state.status === "signedIn" ? state.user.id : "public"} api={api} /> : null}
        {state.status === "disabled" ? <span className="pill pill-amber">Public demo</span> : null}
        {state.status === "signedIn" ? (
          <>
            <span className="user" title={state.user.email}>
              <span className="sr-only">Signed in as </span>
              {state.user.email}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={signingOut}
              onClick={async () => {
                setSigningOut(true);
                try {
                  await signOut();
                } finally {
                  setSigningOut(false);
                }
              }}
            >
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </>
        ) : null}
      </div>
    </header>
  );
}

function HealthPill({ api }: { api: ItemsApi }) {
  const { health, check } = useHealth(api, true);
  const label =
    health.state === "checking" ? "Checking API…" : health.state === "ok" ? "API online" : "API unreachable";
  return (
    <button
      type="button"
      className={`pill pill-health is-${health.state}`}
      onClick={() => void check()}
      title={health.state === "down" ? `${health.message} Click to check again.` : "Click to check the API again"}
      aria-live="polite"
    >
      <span className="dot" aria-hidden="true" />
      {label}
    </button>
  );
}
