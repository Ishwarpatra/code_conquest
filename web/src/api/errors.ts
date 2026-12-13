/**
 * One error type for everything that can go wrong talking to the API.
 * `status` is 0 when no HTTP response arrived (offline, CORS, timeout) or
 * the request was refused before it was sent.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message?: string,
  ) {
    super(message ?? describeApiError(status, code));
    this.name = "ApiError";
  }

  get isUnauthorized(): boolean {
    return this.status === 401 || this.code === "not_signed_in";
  }

  get isNotFound(): boolean {
    return this.status === 404 || this.code === "not_found";
  }
}

const KNOWN: Record<string, string> = {
  not_found: "That doesn't exist, or you don't have access to it.",
  invalid_json: "The request was not valid JSON. This is a bug in the app; please report it.",
  payload_too_large: "That request is too large for the API.",
  method_not_allowed: "The API doesn't allow that action.",
  unauthorized: "Your session has expired or isn't valid. Sign in again.",
  not_signed_in: "Sign in to continue.",
  demo_user_required: "Pick a demo user to continue.",
  unknown_demo_user: "That demo user no longer exists. Pick another.",
  forbidden: "You don't have permission to do that.",
  too_many_requests: "The API is receiving too many requests. Wait a moment and try again.",
  network_error:
    "Couldn't reach the API. Check your connection and VITE_API_BASE_URL, and make sure the backend's CORS list includes this exact origin.",
  timeout: "The API took too long to respond. Try again.",
  invalid_response: "The API sent a response this app didn't expect.",
  unsupported_file_type: "Upload a .zip, .tar.gz, .ipynb or source file.",
  file_too_large: "That file is larger than the upload limit.",
  upload_failed: "The file upload failed. Try again.",
  not_ready: "That step isn't ready yet, or it has already moved on. Reload to see where the project is.",
  suggestion_running: "A fix is already being written for that finding.",
  too_many_suggestions: "This project has reached its limit of fix suggestions.",
  answers_closed: "Answers are closed for this project.",
  upload_not_allowed: "A new version can't be uploaded right now.",
  conflict: "Someone else changed this project. Reload and try again.",
};

export function describeApiError(status: number, code: string): string {
  const known = KNOWN[code];
  if (known) return known;
  if (status >= 500) return `The API had a problem (HTTP ${status}). Try again in a moment.`;
  if (status > 0) return `The request failed (HTTP ${status}${code && !code.startsWith("http_") ? `, ${code}` : ""}).`;
  return "Something went wrong talking to the API.";
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

export function messageFrom(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong.";
}
