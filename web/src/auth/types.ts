export interface AuthUser {
  /** Cognito `sub`. Also the backend's data partition key. */
  id: string;
  /** Email used to sign in, for display. */
  email: string;
}

export type SignUpResult = { next: "confirm"; destination?: string } | { next: "signIn" };
export type SignInResult = { next: "done"; user: AuthUser } | { next: "confirm" };

/**
 * The app only talks to auth through this interface, so the Cognito
 * implementation can be swapped (or faked in tests) without touching UI code.
 */
export interface AuthService {
  readonly enabled: boolean;
  getCurrentUser(): Promise<AuthUser | null>;
  /** Short-lived access token for the API, refreshed when needed. */
  getAccessToken(): Promise<string | null>;
  signUp(email: string, password: string): Promise<SignUpResult>;
  confirmSignUp(email: string, code: string): Promise<void>;
  resendSignUpCode(email: string): Promise<{ destination?: string }>;
  signIn(email: string, password: string): Promise<SignInResult>;
  /** Emails a code for choosing a new password. */
  resetPassword(email: string): Promise<{ destination?: string }>;
  confirmResetPassword(email: string, code: string, newPassword: string): Promise<void>;
  signOut(): Promise<void>;
}

export class AuthFlowError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AuthFlowError";
  }
}

/** Used when VITE_AUTH_ENABLED=false: no tokens, and auth actions are unavailable. */
export const disabledAuth: AuthService = {
  enabled: false,
  getCurrentUser: async () => null,
  getAccessToken: async () => null,
  signUp: unavailable,
  confirmSignUp: unavailable,
  resendSignUpCode: unavailable,
  signIn: unavailable,
  resetPassword: unavailable,
  confirmResetPassword: unavailable,
  signOut: async () => undefined,
};

async function unavailable(): Promise<never> {
  throw new AuthFlowError("auth_disabled", "Sign-in is turned off for this deployment.");
}
