import { createContext, useContext, type ReactNode } from "react";
import type { AuditApi } from "../api/client";
import type { PlatformConfig, UserProfile } from "../api/types";

export interface SessionValue {
  api: AuditApi;
  config: PlatformConfig;
  user: UserProfile;
  mode: "demo" | "cognito";
  setUser: (user: UserProfile) => void;
  /** Demo: back to the role picker. Cognito: sign out. */
  leave: (notice?: string) => void;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ value, children }: { value: SessionValue; children: ReactNode }) {
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside <SessionProvider>");
  return value;
}

/** For components (like the header) that also render before anyone has signed in. */
export function useOptionalSession(): SessionValue | null {
  return useContext(SessionContext);
}
