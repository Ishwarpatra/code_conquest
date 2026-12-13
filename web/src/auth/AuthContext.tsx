import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AuthService, AuthUser, SignInResult, SignUpResult } from "./types";

export type AuthState =
  | { status: "loading" }
  | { status: "disabled" }
  | { status: "signedOut"; notice?: string }
  | { status: "signedIn"; user: AuthUser };

interface AuthContextValue {
  state: AuthState;
  service: AuthService;
  signUp(email: string, password: string): Promise<SignUpResult>;
  confirmSignUp(email: string, code: string): Promise<void>;
  resendSignUpCode(email: string): Promise<{ destination?: string }>;
  signIn(email: string, password: string): Promise<SignInResult>;
  resetPassword(email: string): Promise<{ destination?: string }>;
  confirmResetPassword(email: string, code: string, newPassword: string): Promise<void>;
  signOut(notice?: string): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ service, children }: { service: AuthService; children: ReactNode }) {
  const [state, setState] = useState<AuthState>(service.enabled ? { status: "loading" } : { status: "disabled" });

  useEffect(() => {
    if (!service.enabled) return;
    let active = true;
    service
      .getCurrentUser()
      .then((user) => {
        if (active) setState(user ? { status: "signedIn", user } : { status: "signedOut" });
      })
      .catch(() => {
        if (active) setState({ status: "signedOut" });
      });
    return () => {
      active = false;
    };
  }, [service]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const result = await service.signIn(email.trim(), password);
      if (result.next === "done") setState({ status: "signedIn", user: result.user });
      return result;
    },
    [service],
  );

  const signOut = useCallback(
    async (notice?: string) => {
      try {
        await service.signOut();
      } finally {
        // Clear local state even if the network call fails, so the previous
        // user's data is never left on screen.
        setState(service.enabled ? (notice ? { status: "signedOut", notice } : { status: "signedOut" }) : { status: "disabled" });
      }
    },
    [service],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      state,
      service,
      signUp: (email, password) => service.signUp(email.trim(), password),
      confirmSignUp: (email, code) => service.confirmSignUp(email.trim(), code.trim()),
      resendSignUpCode: (email) => service.resendSignUpCode(email.trim()),
      signIn,
      resetPassword: (email) => service.resetPassword(email.trim()),
      confirmResetPassword: (email, code, newPassword) => service.confirmResetPassword(email.trim(), code.trim(), newPassword),
      signOut,
    }),
    [state, service, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside <AuthProvider>");
  return value;
}
