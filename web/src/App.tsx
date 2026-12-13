import { useCallback, useEffect, useState } from "react";
import type { AuditApi } from "./api/client";
import { ApiError, messageFrom } from "./api/errors";
import type { PlatformConfig, UserProfile } from "./api/types";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import type { AuthService } from "./auth/types";
import { Header } from "./components/Header";
import { ProfileSetup } from "./components/ProfileSetup";
import { Notice, Spinner } from "./components/ui";
import { AdminPage } from "./pages/AdminPage";
import { Dashboard } from "./pages/Dashboard";
import { EvidencePage } from "./pages/EvidencePage";
import { ProjectPage } from "./pages/ProjectPage";
import { LandingPage } from "./landing/LandingPage";
import { SignInPage } from "./landing/SignInPage";
import { navigate, useRoute } from "./router";
import { demoIdentity } from "./session/demoIdentity";
import { SessionProvider, useSession, type SessionValue } from "./session/Session";

export interface AppProps {
  api: AuditApi;
  auth: AuthService;
}

export function App({ api, auth }: AppProps) {
  return (
    <AuthProvider service={auth}>
      <Root api={api} />
    </AuthProvider>
  );
}

function Root({ api }: { api: AuditApi }) {
  const auth = useAuth();
  const mode: "demo" | "cognito" = auth.service.enabled ? "cognito" : "demo";
  const [config, setConfig] = useState<PlatformConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [demoId, setDemoId] = useState<string | null>(() => (mode === "demo" ? demoIdentity.get() : null));
  const [notice, setNotice] = useState<string | undefined>();
  const route = useRoute();

  useEffect(() => {
    const controller = new AbortController();
    setConfigError(null);
    api
      .config(controller.signal)
      .then(setConfig)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setConfigError(messageFrom(error));
      });
    return () => controller.abort();
  }, [api, attempt]);

  const chooseDemo = useCallback((id: string | null, message?: string) => {
    demoIdentity.set(id);
    setDemoId(id);
    setNotice(message);
    if (id === null) window.location.hash = "#/signin";
    else if (window.location.hash) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);

  const signOut = auth.signOut;
  const leave = useCallback(
    (message?: string) => {
      if (mode === "demo") {
        chooseDemo(null, message);
        return;
      }
      if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
      void signOut(message);
    },
    [mode, chooseDemo, signOut],
  );

  // A recruiter opening a student's evidence link has no account: skip sign-in entirely.
  if (route.name === "evidence") {
    return (
      <Frame>
        <EvidencePage api={api} token={route.token} />
      </Frame>
    );
  }

  if (configError) {
    return (
      <Frame>
        <div className="center-stage narrow">
          <Notice
            tone="error"
            title="Can't reach the codeconquest API"
            action={
              <button type="button" className="btn btn-sm" onClick={() => setAttempt((n) => n + 1)}>
                Try again
              </button>
            }
          >
            {configError}
          </Notice>
        </div>
      </Frame>
    );
  }

  if (!config || auth.state.status === "loading") {
    return (
      <Frame>
        <div className="center-stage">
          <Spinner label="Loading…" />
          <p className="dim">Loading…</p>
        </div>
      </Frame>
    );
  }

  const mismatch =
    config.authMode !== mode ? (
      <Notice tone="warning" title="Sign-in settings don't match the backend">
        The API is in {config.authMode === "demo" ? "demo" : "Cognito"} mode but this frontend has VITE_AUTH_ENABLED=
        {mode === "cognito" ? "true" : "false"}. Set them to match, or requests will be refused.
      </Notice>
    ) : null;

  if (mode === "demo" && !demoId) {
    return <SignedOut mode="demo" config={config} onPickDemo={(id) => chooseDemo(id)} notice={notice} mismatch={mismatch} />;
  }
  if (mode === "cognito" && auth.state.status !== "signedIn") {
    const n = auth.state.status === "signedOut" ? auth.state.notice : undefined;
    return <SignedOut mode="cognito" config={config} notice={n} mismatch={mismatch} />;
  }

  const identityKey = mode === "demo" ? demoId! : auth.state.status === "signedIn" ? auth.state.user.id : "";
  // Keyed by identity: switching users drops all state from the previous one.
  return <SessionGate key={identityKey} api={api} config={config} mode={mode} leave={leave} mismatch={mismatch} />;
}

/** The public side: the landing page, and the sign-in page at #/signin. A notice (such as "session ended") goes straight to sign-in. */
function SignedOut({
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
  mismatch: React.ReactNode;
}) {
  const route = useRoute();
  useEffect(() => {
    if (notice) navigate("#/signin");
  }, [notice]);
  const pick = onPickDemo ? { onPickDemo } : {};
  return route.name === "signin" ? (
    <SignInPage mode={mode} config={config} notice={notice} mismatch={mismatch} {...pick} />
  ) : (
    <LandingPage mode={mode} config={config} mismatch={mismatch} {...pick} />
  );
}

function SessionGate({
  api,
  config,
  mode,
  leave,
  mismatch,
}: {
  api: AuditApi;
  config: PlatformConfig;
  mode: "demo" | "cognito";
  leave: SessionValue["leave"];
  mismatch: React.ReactNode;
}) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api
      .me(controller.signal)
      .then(setUser)
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        const err = e instanceof ApiError ? e : new ApiError(0, "unknown", messageFrom(e));
        if (err.code === "unknown_demo_user" || err.code === "demo_user_required") leave(err.message);
        else if (err.isUnauthorized) leave("Your session ended. Sign in again to continue.");
        else setError(err);
      });
    return () => controller.abort();
  }, [api, attempt, leave]);

  if (error) {
    return (
      <Frame>
        <div className="center-stage narrow">
          <Notice
            tone="error"
            title="Couldn't load your profile"
            action={
              <button type="button" className="btn btn-sm" onClick={() => { setError(null); setAttempt((n) => n + 1); }}>
                Try again
              </button>
            }
          >
            {error.message}
          </Notice>
        </div>
      </Frame>
    );
  }
  if (!user) {
    return (
      <Frame>
        <div className="center-stage">
          <Spinner label="Signing you in…" />
        </div>
      </Frame>
    );
  }

  const value: SessionValue = { api, config, user, mode, setUser, leave };
  return (
    <SessionProvider value={value}>
      <Shell mismatch={mismatch} />
    </SessionProvider>
  );
}

function Shell({ mismatch }: { mismatch: React.ReactNode }) {
  const { user, mode } = useSession();
  const route = useRoute();
  const needsProfile = mode === "cognito" && user.name === "New user";

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Header />
      <main id="main" tabIndex={-1}>
        {mismatch}
        {mode === "demo" ? (
          <Notice tone="warning" title="Demo mode">
            Anyone can pick any demo role, and everyone shares the same data. Use this for demos only, not for real or
            confidential projects.
          </Notice>
        ) : null}
        {needsProfile ? (
          <ProfileSetup />
        ) : route.name === "project" ? (
          <ProjectPage key={route.id} id={route.id} tab={route.tab} />
        ) : route.name === "admin" && user.role === "admin" ? (
          <AdminPage />
        ) : (
          <Dashboard />
        )}
      </main>
      <Footer />
    </div>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Header />
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      <Footer />
    </div>
  );
}

function Footer() {
  return (
    <footer className="foot">
      <span>codeconquest · The AI Judge and AI Council can be wrong. Every verdict is kept in the audit log, and reviewers can add or dismiss findings.</span>
    </footer>
  );
}
