import "@fontsource-variable/inter-tight";
import "./styles.css";
import "./ai.css";
import "./landing/landing.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createApiClient } from "./api/client";
import { App } from "./App";
import { disabledAuth, type AuthService } from "./auth/types";
import { ConfigErrorScreen } from "./components/ConfigErrorScreen";
import { ParticleField } from "./components/ParticleField";
import { ConfigError, parseConfig, type AppConfig } from "./config";
import { demoIdentity } from "./session/demoIdentity";

const root = createRoot(document.getElementById("root")!);

async function start() {
  let config: AppConfig;
  try {
    config = parseConfig(import.meta.env, window.location.origin);
  } catch (error) {
    const problems = error instanceof ConfigError ? error.problems : [String(error)];
    root.render(
      <StrictMode>
        <ParticleField />
        <ConfigErrorScreen problems={problems} />
      </StrictMode>,
    );
    return;
  }

  let auth: AuthService = disabledAuth;
  if (config.authEnabled && config.cognito) {
    // Loaded on demand so a build with auth disabled never ships Amplify.
    const { createCognitoAuthService } = await import("./auth/cognito");
    auth = createCognitoAuthService(config.cognito);
  }

  const api = createApiClient({
    baseUrl: config.apiBaseUrl,
    uploadUrl: config.uploadUrl,
    getHeaders: async (): Promise<Record<string, string>> => {
      if (auth.enabled) {
        const token = await auth.getAccessToken();
        return token ? { Authorization: `Bearer ${token}` } : {};
      }
      const demoUser = demoIdentity.get();
      return demoUser ? { "X-Demo-User": demoUser } : {};
    },
  });

  root.render(
    <StrictMode>
      <ParticleField />
      <App api={api} auth={auth} />
    </StrictMode>,
  );
}

void start();
