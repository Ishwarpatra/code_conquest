export const TITLE_MIN = 1;
export const TITLE_MAX = 160;

export type TitleCheck =
  | { ok: true; value: string }
  | { ok: false; value: string; message: string };

/**
 * Mirrors the backend rule exactly: the title is trimmed, then its
 * JavaScript string length must be 1 to 160. Using the same measure means
 * the form never accepts a title that the API would reject.
 */
export function checkTitle(raw: string): TitleCheck {
  const value = raw.trim();
  if (value.length < TITLE_MIN) return { ok: false, value, message: "Enter a title." };
  if (value.length > TITLE_MAX) {
    const over = value.length - TITLE_MAX;
    return {
      ok: false,
      value,
      message: `Keep the title to ${TITLE_MAX} characters. Remove ${over} character${over === 1 ? "" : "s"}.`,
    };
  }
  return { ok: true, value };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function checkEmail(raw: string): string | null {
  const value = raw.trim();
  if (!value) return "Enter your email address.";
  if (!EMAIL.test(value)) return "Enter a valid email address, like you@example.com.";
  return null;
}

/** Matches the user pool password policy in the CDK stack. */
export const passwordRules: { id: string; label: string; test: (value: string) => boolean }[] = [
  { id: "length", label: "At least 8 characters", test: (v) => v.length >= 8 },
  { id: "lower", label: "A lowercase letter", test: (v) => /[a-z]/.test(v) },
  { id: "upper", label: "An uppercase letter", test: (v) => /[A-Z]/.test(v) },
  { id: "digit", label: "A number", test: (v) => /\d/.test(v) },
];

export function checkNewPassword(value: string): string | null {
  const missing = passwordRules.filter((rule) => !rule.test(value));
  if (missing.length === 0) return null;
  return `Password needs: ${missing.map((rule) => rule.label.toLowerCase()).join(", ")}.`;
}

export function checkCode(raw: string): string | null {
  const value = raw.trim();
  if (!value) return "Enter the code from the email.";
  if (!/^\d{4,8}$/.test(value)) return "The code is the 6-digit number from the email.";
  return null;
}
