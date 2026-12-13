import { AuthFlowError, type AuthService, type AuthUser } from "../src/auth/types";

/** In-memory Cognito stand-in: sign-up sends code 123456, tokens are "token-<sub>". */
export function createFakeAuth() {
  const users = new Map<string, { password: string; confirmed: boolean; sub: string }>();
  let current: AuthUser | null = null;
  let n = 0;

  const cognitoError = (name: string) => Object.assign(new Error(name), { name });

  const service: AuthService = {
    enabled: true,
    getCurrentUser: async () => current,
    getAccessToken: async () => (current ? `token-${current.id}` : null),
    async signUp(email, password) {
      if (users.has(email)) throw cognitoError("UsernameExistsException");
      users.set(email, { password, confirmed: false, sub: `sub-${++n}` });
      return { next: "confirm", destination: email.replace(/^(.).*@/, "$1***@") };
    },
    async confirmSignUp(email, code) {
      const user = users.get(email);
      if (!user || code !== "123456") throw cognitoError("CodeMismatchException");
      user.confirmed = true;
    },
    async resendSignUpCode(email) {
      if (!users.has(email)) throw new AuthFlowError("x", "unknown");
      return { destination: email };
    },
    async signIn(email, password) {
      const user = users.get(email);
      if (!user || user.password !== password) throw cognitoError("NotAuthorizedException");
      if (!user.confirmed) return { next: "confirm" };
      current = { id: user.sub, email };
      return { next: "done", user: current };
    },
    async resetPassword(email) {
      // Like Cognito with preventUserExistenceErrors: unknown emails get the same answer.
      return { destination: email.replace(/^(.).*@/, "$1***@") };
    },
    async confirmResetPassword(email, code, newPassword) {
      const user = users.get(email);
      if (!user || code !== "654321") throw cognitoError("CodeMismatchException");
      user.password = newPassword;
    },
    async signOut() {
      current = null;
    },
  };

  return {
    service,
    addUser(email: string, password: string, sub: string) {
      users.set(email, { password, confirmed: true, sub });
    },
  };
}
