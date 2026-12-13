import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useAuth } from "../auth/AuthContext";
import { describeAuthError } from "../auth/errors";
import { checkCode, checkEmail, checkNewPassword, passwordRules } from "../validation";
import { Notice } from "./ui";

type Mode = "signIn" | "signUp" | "confirm" | "forgot" | "reset";
type Message = { tone: "success" | "info" | "error"; text: string } | null;

export function AuthScreen({ notice }: { notice?: string | undefined }) {
  const auth = useAuth();
  const id = useId();
  const [mode, setMode] = useState<Mode>("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [message, setMessage] = useState<Message>(notice ? { tone: "info", text: notice } : null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const focusField = useRef<string | null>(null);

  useEffect(() => {
    const target = focusField.current;
    focusField.current = null;
    if (target) document.getElementById(target)?.focus();
  }, [mode]);

  function go(next: Mode, msg: Message = null, focus?: string) {
    setMode(next);
    setMessage(msg);
    setAttempted(false);
    setCode("");
    if (next !== "confirm") setPassword("");
    setShowPassword(false);
    focusField.current = focus ?? null;
  }

  // "reset" is where a new password is chosen, so it follows the sign-up rules.
  const newPassword = mode === "signUp" || mode === "reset";
  const hasPassword = mode === "signIn" || newPassword;
  const hasCode = mode === "confirm" || mode === "reset";
  const emailError = attempted ? checkEmail(email) : null;
  const passwordError = attempted
    ? newPassword
      ? checkNewPassword(password)
      : password
        ? null
        : "Enter your password."
    : null;
  const codeError = attempted ? checkCode(code) : null;

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch (error) {
      setMessage({ tone: "error", text: describeAuthError(error) });
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setAttempted(true);

    if (mode === "signIn") {
      if (checkEmail(email) || !password) return;
      await run(async () => {
        const result = await auth.signIn(email, password);
        if (result.next === "confirm") {
          go("confirm", { tone: "info", text: "Confirm your email before signing in. Enter the code we emailed you, or send a new one." }, `${id}-code`);
        }
      });
    } else if (mode === "signUp") {
      if (checkEmail(email) || checkNewPassword(password)) return;
      await run(async () => {
        const result = await auth.signUp(email, password);
        if (result.next === "confirm") {
          go(
            "confirm",
            { tone: "success", text: `Account created. We sent a confirmation code to ${result.destination ?? email}.` },
            `${id}-code`,
          );
        } else {
          go("signIn", { tone: "success", text: "Account created. Sign in to continue." }, `${id}-password`);
        }
      });
    } else if (mode === "forgot") {
      if (checkEmail(email)) return;
      await run(async () => {
        const result = await auth.resetPassword(email);
        go(
          "reset",
          { tone: "success", text: `If an account uses this email, we sent a code to ${result.destination ?? email}. Enter it and choose a new password.` },
          `${id}-code`,
        );
      });
    } else if (mode === "reset") {
      if (checkEmail(email) || checkCode(code) || checkNewPassword(password)) return;
      await run(async () => {
        await auth.confirmResetPassword(email, code, password);
        go("signIn", { tone: "success", text: "Password changed. Sign in with your new password." }, `${id}-password`);
      });
    } else {
      if (checkEmail(email) || checkCode(code)) return;
      await run(async () => {
        await auth.confirmSignUp(email, code);
        go("signIn", { tone: "success", text: "Email confirmed. Sign in to continue." }, `${id}-password`);
      });
    }
  }

  async function resend() {
    if (checkEmail(email)) {
      setAttempted(true);
      return;
    }
    await run(async () => {
      const result = mode === "reset" ? await auth.resetPassword(email) : await auth.resendSignUpCode(email);
      setMessage({ tone: "success", text: `A new code is on its way to ${result.destination ?? email}.` });
    });
  }

  const titles: Record<Mode, string> = {
    signIn: "Sign in",
    signUp: "Create your account",
    confirm: "Confirm your email",
    forgot: "Reset your password",
    reset: "Choose a new password",
  };
  const submitLabel: Record<Mode, [string, string]> = {
    signIn: ["Sign in", "Signing in…"],
    signUp: ["Create account", "Creating account…"],
    confirm: ["Confirm email", "Confirming…"],
    forgot: ["Send reset code", "Sending…"],
    reset: ["Change password", "Changing password…"],
  };

  return (
      <div className="card auth-card">
        {mode === "signIn" || mode === "signUp" ? (
          <div className="seg" role="group" aria-label="Choose sign in or sign up">
            <button type="button" aria-pressed={mode === "signIn"} onClick={() => go("signIn", null, `${id}-email`)}>
              Sign in
            </button>
            <button type="button" aria-pressed={mode === "signUp"} onClick={() => go("signUp", null, `${id}-email`)}>
              Create account
            </button>
          </div>
        ) : null}

        <h2 ref={headingRef} className="auth-title">
          {titles[mode]}
        </h2>

        {message ? (
          <Notice tone={message.tone === "error" ? "error" : message.tone === "success" ? "success" : "info"}>
            <span role={message.tone === "error" ? undefined : "status"}>{message.text}</span>
          </Notice>
        ) : null}

        <form onSubmit={submit} noValidate aria-busy={busy}>
          <div className="field">
            <label className="field-label" htmlFor={`${id}-email`}>
              Email
            </label>
            <input
              id={`${id}-email`}
              className="input"
              type="email"
              inputMode="email"
              autoComplete={mode === "signUp" ? "email" : "username"}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={emailError ? true : undefined}
              aria-describedby={emailError ? `${id}-email-error` : undefined}
              readOnly={busy || mode === "confirm" || mode === "reset"}
            />
            {emailError ? (
              <p id={`${id}-email-error`} className="field-error">
                {emailError}
              </p>
            ) : null}
            {mode === "confirm" || mode === "reset" ? (
              <button type="button" className="text-btn" onClick={() => go(mode === "reset" ? "forgot" : "signUp", null, `${id}-email`)}>
                Use a different email
              </button>
            ) : null}
          </div>

          {hasCode ? (
            <div className="field">
              <label className="field-label" htmlFor={`${id}-code`}>
                {mode === "reset" ? "Reset code" : "Confirmation code"}
              </label>
              <input
                id={`${id}-code`}
                className="input mono"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                aria-invalid={codeError ? true : undefined}
                aria-describedby={`${id}-code-hint${codeError ? ` ${id}-code-error` : ""}`}
                readOnly={busy}
              />
              <p id={`${id}-code-hint`} className="hint">
                Check your inbox (and spam folder) for an email from Cognito.
              </p>
              {codeError ? (
                <p id={`${id}-code-error`} className="field-error">
                  {codeError}
                </p>
              ) : null}
            </div>
          ) : null}

          {hasPassword ? (
            <div className="field">
              <label className="field-label" htmlFor={`${id}-password`}>
                {mode === "reset" ? "New password" : "Password"}
              </label>
              <div className="input-wrap">
                <input
                  id={`${id}-password`}
                  className="input"
                  type={showPassword ? "text" : "password"}
                  autoComplete={newPassword ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={passwordError ? true : undefined}
                  aria-describedby={[newPassword ? `${id}-rules` : "", passwordError ? `${id}-password-error` : ""].filter(Boolean).join(" ") || undefined}
                  readOnly={busy}
                />
                <button
                  type="button"
                  className="text-btn reveal"
                  aria-pressed={showPassword}
                  aria-controls={`${id}-password`}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
              {newPassword ? (
                <ul id={`${id}-rules`} className="rules" aria-label="Password requirements">
                  {passwordRules.map((rule) => {
                    const met = rule.test(password);
                    return (
                      <li key={rule.id} className={met ? "met" : undefined}>
                        <span aria-hidden="true" className="rule-mark" />
                        {rule.label}
                        <span className="sr-only">{met ? " (done)" : " (not yet)"}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              {passwordError ? (
                <p id={`${id}-password-error`} className="field-error">
                  {passwordError}
                </p>
              ) : null}
            </div>
          ) : null}

          {mode === "signIn" ? (
            <p className="forgot-row">
              <button type="button" className="text-btn" onClick={() => go("forgot", null, `${id}-email`)} disabled={busy}>
                Forgot password?
              </button>
            </p>
          ) : null}

          <button type="submit" className="btn btn-block" disabled={busy}>
            {busy ? submitLabel[mode][1] : submitLabel[mode][0]}
          </button>
        </form>

        {mode !== "signIn" && mode !== "signUp" ? (
          <div className="auth-foot">
            {hasCode ? (
              <button type="button" className="text-btn" onClick={resend} disabled={busy}>
                Send a new code
              </button>
            ) : null}
            <button type="button" className="text-btn" onClick={() => go("signIn", null, `${id}-password`)} disabled={busy}>
              Back to sign in
            </button>
          </div>
        ) : null}
      </div>
  );
}
