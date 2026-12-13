import { useEffect } from "react";
import type { ItemsApi } from "./api/types";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import type { AuthService } from "./auth/types";
import { AuthScreen } from "./components/AuthScreen";
import { Header } from "./components/Header";
import { ItemsPage } from "./components/ItemsPage";
import { Spinner } from "./components/ui";

export function App({ api, auth }: { api: ItemsApi; auth: AuthService }) {
  return (
    <AuthProvider service={auth}>
      <Shell api={api} />
    </AuthProvider>
  );
}

function Shell({ api }: { api: ItemsApi }) {
  const { state, signOut } = useAuth();

  // A signed-out screen should never keep a link to someone's item.
  useEffect(() => {
    if (state.status === "signedOut") clearItemRoute();
  }, [state.status]);

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Header api={api} />
      <main id="main" tabIndex={-1}>
        {state.status === "loading" ? (
          <div className="center-stage">
            <Spinner label="Checking your session…" />
            <p className="dim">Checking your session…</p>
          </div>
        ) : null}

        {state.status === "signedOut" ? <AuthScreen notice={state.notice} /> : null}

        {state.status === "disabled" ? (
          <ItemsPage api={api} publicMode onSessionExpired={() => undefined} />
        ) : null}

        {state.status === "signedIn" ? (
          // Keyed by user: switching accounts remounts the page, dropping the
          // previous user's items and aborting their in-flight requests.
          <ItemsPage
            key={state.user.id}
            api={api}
            publicMode={false}
            onSessionExpired={() => void signOut("Your session ended. Sign in again to continue.")}
          />
        ) : null}
      </main>
      <footer className="foot">
        <span>Built on the AWS Serverless Starter API.</span>
      </footer>
    </div>
  );
}

function clearItemRoute() {
  if (window.location.hash) window.history.replaceState(null, "", window.location.pathname + window.location.search);
}
