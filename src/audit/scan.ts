import type { TextFile } from "./extract";
import type { Finding } from "./model";

/**
 * Deterministic secret and personal-data scan. It runs before any model call:
 * matches are masked so the model never sees them, and secrets become
 * findings of their own (they don't depend on the model noticing them).
 */

type Rule = { id: string; kind: "secret" | "personal"; label: string; pattern: RegExp; mask: string };

const RULES: Rule[] = [
  { id: "private_key", kind: "secret", label: "Private key", pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, mask: "[MASKED_PRIVATE_KEY]" },
  { id: "aws_access_key", kind: "secret", label: "AWS access key ID", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, mask: "[MASKED_AWS_KEY_ID]" },
  { id: "aws_secret", kind: "secret", label: "AWS secret access key", pattern: /(aws_secret_access_key|secret_access_key)(["']?\s*[:=]\s*["']?)[A-Za-z0-9/+=]{40}/gi, mask: "$1$2[MASKED_SECRET]" },
  { id: "api_token", kind: "secret", label: "API token", pattern: /\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40,}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|hf_[A-Za-z0-9]{30,})\b/g, mask: "[MASKED_TOKEN]" },
  { id: "hardcoded_credential", kind: "secret", label: "Hard-coded password or key", pattern: /\b(password|passwd|pwd|api[_-]?key|secret|token|auth[_-]?token)(["']?\s*[:=]\s*)(["'])(?!\[MASKED)[^"'\s]{6,}\3/gi, mask: "$1$2$3[MASKED_SECRET]$3" },
  { id: "connection_string", kind: "secret", label: "Database URL with password", pattern: /\b((?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|mssql):\/\/[^:\s/]+:)[^@\s]+@/gi, mask: "$1[MASKED_SECRET]@" },
  { id: "email", kind: "personal", label: "email address", pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, mask: "[MASKED_EMAIL]" },
  { id: "pan", kind: "personal", label: "PAN number", pattern: /\b[A-Z]{3}[ABCFGHLJPT][A-Z]\d{4}[A-Z]\b/g, mask: "[MASKED_PAN]" },
  { id: "aadhaar", kind: "personal", label: "Aadhaar number", pattern: /\b[2-9]\d{3}[ -]\d{4}[ -]\d{4}\b/g, mask: "[MASKED_AADHAAR]" },
  { id: "phone_in", kind: "personal", label: "phone number", pattern: /(?<![\d.])(?:\+91[ -]?|0)?[6-9]\d{4}[ -]?\d{5}(?![\d.])/g, mask: "[MASKED_PHONE]" },
  { id: "card", kind: "personal", label: "card number", pattern: /\b(?:\d{4}[ -]){3}\d{4}\b/g, mask: "[MASKED_CARD]" },
];

const PLURALS: Record<string, string> = {
  email: "email addresses",
  pan: "PAN numbers",
  aadhaar: "Aadhaar numbers",
  phone_in: "phone numbers",
  card: "card numbers",
};

export interface ScanResult {
  files: TextFile[];
  findings: Omit<Finding, "id" | "version" | "status">[];
  counts: Record<string, number>;
}

function lineOf(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

function locate(file: TextFile, index: number): string {
  if (file.kind === "notebook") {
    const before = file.text.slice(0, index);
    const cell = [...before.matchAll(/# (?:%% )?\[cell (\d+)/g)].pop()?.[1];
    return cell ? `cell ${cell}` : `line ${lineOf(file.text, index)}`;
  }
  return `line ${lineOf(file.text, index)}`;
}

/** Masks secrets and personal data in free text, using the same rules as the scan. Used before anything becomes public. */
export function maskSensitive(value: string): string {
  let out = value;
  for (const rule of RULES) {
    rule.pattern.lastIndex = 0;
    out = out.replace(rule.pattern, rule.mask);
  }
  return out;
}

/** Masks secrets and personal data in a piece of free text, e.g. a team's written answer, before a model sees it. */
export function maskText(value: string): string {
  return scanFiles([{ path: "text.txt", kind: "doc", text: value }]).files[0]!.text;
}

export function scanFiles(input: TextFile[]): ScanResult {
  const counts: Record<string, number> = {};
  const findings: ScanResult["findings"] = [];
  const personal = new Map<string, { label: string; files: Set<string>; first: { file: string; location: string } }>();

  const files = input.map((file) => {
    let text = file.text;
    for (const rule of RULES) {
      rule.pattern.lastIndex = 0;
      const first = rule.pattern.exec(text);
      if (!first) continue;
      rule.pattern.lastIndex = 0;
      const n = text.match(rule.pattern)?.length ?? 0;
      counts[rule.id] = (counts[rule.id] ?? 0) + n;
      const location = locate({ ...file, text }, first.index);

      if (rule.kind === "secret") {
        findings.push({
          title: `${rule.label} exposed in ${file.path}`,
          severity: "high",
          category: "privacy",
          evidence: { file: file.path, location, excerpt: `${n} match${n === 1 ? "" : "es"} (masked before AI analysis)` },
          fix: "Remove the secret from the code, rotate it, and load it from a secrets manager or environment variable at runtime.",
          source: "scanner",
        });
      } else {
        const entry = personal.get(rule.id) ?? { label: rule.label, files: new Set<string>(), first: { file: file.path, location } };
        entry.files.add(file.path);
        personal.set(rule.id, entry);
      }
      text = text.replace(rule.pattern, rule.mask);
    }
    return { ...file, text };
  });

  for (const [id, entry] of personal) {
    findings.push({
      title: `Personal data in project files: ${counts[id]} ${counts[id] === 1 ? entry.label : PLURALS[id] ?? `${entry.label}s`}`,
      severity: id === "aadhaar" || id === "pan" || id === "card" ? "high" : "medium",
      category: "privacy",
      evidence: { file: entry.first.file, location: entry.first.location, excerpt: `Found in ${entry.files.size} file${entry.files.size === 1 ? "" : "s"}; masked before AI analysis` },
      fix: "Remove real personal data from code, notebooks and outputs. Use synthetic or anonymised samples, and clear notebook outputs before sharing.",
      source: "scanner",
    });
  }
  return { files, findings, counts };
}
