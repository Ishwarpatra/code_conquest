import { AuthFlowError } from "./types";

const MESSAGES: Record<string, string> = {
  // The user pool sets preventUserExistenceErrors, so a wrong email and a
  // wrong password both come back as NotAuthorizedException.
  NotAuthorizedException: "Incorrect email or password.",
  UserNotFoundException: "Incorrect email or password.",
  UsernameExistsException: "An account with this email already exists. Sign in instead.",
  InvalidPasswordException:
    "That password doesn't meet the policy: at least 8 characters with an uppercase letter, a lowercase letter and a number.",
  CodeMismatchException: "That code is incorrect. Check the latest email and try again.",
  ExpiredCodeException: "That code has expired. Request a new one.",
  AliasExistsException: "An account with this email already exists. Sign in instead.",
  LimitExceededException: "Too many attempts. Wait a few minutes and try again.",
  TooManyRequestsException: "Too many attempts. Wait a few minutes and try again.",
  TooManyFailedAttemptsException: "Too many attempts. Wait a few minutes and try again.",
  CodeDeliveryFailureException: "Cognito couldn't send the email. Check the address or the pool's email settings.",
  UserNotConfirmedException: "Confirm your email before signing in.",
  PasswordResetRequiredException: "This account needs a new password. Use \"Forgot password?\" to choose one.",
  InvalidParameterException: "This account can't reset its password yet. Confirm your email first, or create the account again.",
  NetworkError: "Couldn't reach Cognito. Check your connection and try again.",
  UserAlreadyAuthenticatedException: "You're already signed in. Reload the page.",
  EmptySignInUsername: "Enter your email address.",
  EmptySignInPassword: "Enter your password.",
  EmptySignUpUsername: "Enter your email address.",
  EmptySignUpPassword: "Enter a password.",
  EmptyConfirmSignUpCode: "Enter the code from the email.",
  EmptyResetPasswordUsername: "Enter your email address.",
  EmptyConfirmResetPasswordUsername: "Enter your email address.",
  EmptyConfirmResetPasswordConfirmationCode: "Enter the code from the email.",
  EmptyConfirmResetPasswordNewPassword: "Enter a new password.",
};

/** Turns Amplify / Cognito errors into sentences people can act on. */
export function describeAuthError(error: unknown): string {
  if (error instanceof AuthFlowError) return error.message;
  const name = (error as { name?: unknown } | null)?.name;
  if (typeof name === "string" && MESSAGES[name]) return MESSAGES[name];
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong with sign-in. Try again.";
}

export function authErrorName(error: unknown): string | undefined {
  if (error instanceof AuthFlowError) return error.code;
  const name = (error as { name?: unknown } | null)?.name;
  return typeof name === "string" ? name : undefined;
}
