import { useState } from "react";
import { brand } from "../brand";
import { href, useRoute } from "../router";
import { useOptionalSession } from "../session/Session";
import { ROLE } from "../status";
import { LandingNav } from "../landing/Motion";
import { Logo } from "./ui";

export function Header() {
  const session = useOptionalSession();
  const route = useRoute();
  const [leaving, setLeaving] = useState(false);

  return (
    <header className="topbar">
      <a className="brand" href={href.dashboard()} aria-label={`${brand.appName} home`}>
        <Logo />
        <span>{brand.appName}</span>
      </a>
      {session ? (
        <>
          <nav className="topnav" aria-label="Main">
            <a href={href.dashboard()} aria-current={route.name === "dashboard" ? "page" : undefined}>
              Dashboard
            </a>
            {session.user.role === "admin" ? (
              <a href={href.admin()} aria-current={route.name === "admin" ? "page" : undefined}>
                Admin
              </a>
            ) : null}
          </nav>
          <div className="topbar-right">
            <span className="user" title={session.user.title || undefined}>
              <span className="sr-only">Signed in as </span>
              <strong>{session.user.name}</strong>
              <span className="user-role">{session.user.title || ROLE[session.user.role]}</span>
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={leaving}
              onClick={() => {
                setLeaving(true);
                session.leave();
              }}
            >
              {session.mode === "demo" ? "Switch user" : leaving ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </>
      ) : (
        <>
          <LandingNav />
          <span className="pill pill-tagline">{brand.tagline}</span>
        </>
      )}
    </header>
  );
}
