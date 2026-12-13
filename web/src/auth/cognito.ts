import { Amplify } from "aws-amplify";
import {
  confirmResetPassword,
  confirmSignUp,
  fetchAuthSession,
  getCurrentUser,
  resendSignUpCode,
  resetPassword,
  signIn,
  signOut,
  signUp,
} from "aws-amplify/auth";
import { cognitoUserPoolsTokenProvider } from "aws-amplify/auth/cognito";
import { sessionStorage } from "aws-amplify/utils";
import type { CognitoConfig } from "../config";
import { AuthFlowError, type AuthService, type AuthUser } from "./types";

/**
 * Cognito user-pool auth through AWS Amplify Auth (SRP, public client,
 * no client secret). Loaded with a dynamic import, so builds with auth
 * disabled never download Amplify.
 */
export function createCognitoAuthService(config: CognitoConfig): AuthService {
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: config.userPoolId,
        userPoolClientId: config.appClientId,
        ...(config.endpoint ? { userPoolEndpoint: config.endpoint } : {}),
        loginWith: { email: true },
        signUpVerificationMethod: "code",
      },
    },
  });

  // Tokens live in sessionStorage: they survive a reload but are dropped
  // when the tab closes, so the 30-day refresh token is not kept around.
  cognitoUserPoolsTokenProvider.setKeyValueStorage(sessionStorage);

  async function currentUser(): Promise<AuthUser | null> {
    try {
      const session = await fetchAuthSession();
      const access = session.tokens?.accessToken;
      if (!access) return null;
      const sub = typeof access.payload.sub === "string" ? access.payload.sub : "";
      const idEmail = session.tokens?.idToken?.payload.email;
      let email = typeof idEmail === "string" ? idEmail : "";
      if (!email) {
        const user = await getCurrentUser();
        email = user.signInDetails?.loginId ?? user.username;
      }
      return sub ? { id: sub, email } : null;
    } catch {
      return null;
    }
  }

  return {
    enabled: true,

    getCurrentUser: currentUser,

    async getAccessToken() {
      try {
        const session = await fetchAuthSession();
        return session.tokens?.accessToken?.toString() ?? null;
      } catch {
        return null;
      }
    },

    async signUp(email, password) {
      const result = await signUp({
        username: email,
        password,
        options: { userAttributes: { email } },
      });
      if (result.nextStep.signUpStep === "CONFIRM_SIGN_UP") {
        const destination = result.nextStep.codeDeliveryDetails?.destination;
        return destination ? { next: "confirm", destination } : { next: "confirm" };
      }
      return { next: "signIn" };
    },

    async confirmSignUp(email, code) {
      await confirmSignUp({ username: email, confirmationCode: code });
    },

    async resendSignUpCode(email) {
      const result = await resendSignUpCode({ username: email });
      return result.destination ? { destination: result.destination } : {};
    },

    async signIn(email, password) {
      let result;
      try {
        result = await signIn({
          username: email,
          password,
          options: { authFlowType: "USER_SRP_AUTH" },
        });
      } catch (error) {
        if ((error as { name?: string }).name === "UserNotConfirmedException") return { next: "confirm" };
        throw error;
      }

      const step = result.nextStep.signInStep;
      if (step === "CONFIRM_SIGN_UP") return { next: "confirm" };
      if (step !== "DONE") {
        // MFA, forced password change and similar are pool settings this
        // starter's stack does not enable. Fail clearly rather than hang.
        await signOut().catch(() => undefined);
        throw new AuthFlowError(
          "unsupported_step",
          `This account needs an extra sign-in step (${step}) that this app doesn't support yet.`,
        );
      }

      const user = await currentUser();
      if (!user) throw new AuthFlowError("no_session", "Signed in, but no session was created. Try again.");
      return { next: "done", user };
    },

    async resetPassword(email) {
      const result = await resetPassword({ username: email });
      const destination = result.nextStep.codeDeliveryDetails?.destination;
      return destination ? { destination } : {};
    },

    async confirmResetPassword(email, code, newPassword) {
      await confirmResetPassword({ username: email, confirmationCode: code, newPassword });
    },

    async signOut() {
      await signOut();
    },
  };
}
