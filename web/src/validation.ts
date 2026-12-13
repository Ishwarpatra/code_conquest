export const NAME_MAX = 120;
export const DESCRIPTION_MAX = 4000;

export function checkProjectName(raw: string): string | null {
  const v = raw.trim();
  if (!v) return "Give the project a name.";
  if (v.length > NAME_MAX) return `Keep the name to ${NAME_MAX} characters.`;
  return null;
}

export function checkDescription(raw: string): string | null {
  const v = raw.trim();
  if (v.length < 20) return "Describe what the project does in at least a sentence (20+ characters). The AI Judge checks these claims against the code.";
  if (v.length > DESCRIPTION_MAX) return `Keep the description to ${DESCRIPTION_MAX} characters.`;
  return null;
}

export const ACCEPTED_UPLOADS = [".zip", ".tar.gz", ".tgz", ".ipynb", ".py", ".r", ".sql", ".js", ".ts", ".java", ".scala", ".go", ".md", ".txt", ".json", ".yaml", ".yml", ".toml", ".cfg", ".ini"];

export function checkUpload(file: File | null, maxBytes: number): string | null {
  if (!file) return "Choose a file to upload.";
  const name = file.name.toLowerCase();
  if (!ACCEPTED_UPLOADS.some((ext) => name.endsWith(ext))) return "Upload a .zip, .tar.gz, .ipynb or a single source file.";
  if (file.size === 0) return "That file is empty.";
  if (file.size > maxBytes) return `That file is ${(file.size / 1048576).toFixed(1)} MB; the limit is ${Math.round(maxBytes / 1048576)} MB. Leave datasets and model weights out.`;
  return null;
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
