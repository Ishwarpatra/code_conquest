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
  title_must_be_1_to_160_characters: "Titles must be between 1 and 160 characters.",
  invalid_json: "The request was not valid JSON. This is a bug in the app; please report it.",
  payload_too_large: "That request is too large for the API.",
  not_found: "That item doesn't exist, or it was already deleted.",
  method_not_allowed: "The API doesn't allow that action on this route.",
  unauthorized: "Your session has expired or isn't valid. Sign in again.",
  not_signed_in: "Sign in to continue.",
  forbidden: "The API refused this request.",
  too_many_requests: "The API is receiving too many requests. Wait a moment and try again.",
  network_error:
    "Couldn't reach the API. Check your connection and VITE_API_BASE_URL, and make sure the backend's CORS list includes this exact origin.",
  timeout: "The API took too long to respond. Try again.",
  invalid_response: "The API sent a response this app didn't expect.",
  invalid_id: "That item ID is not valid.",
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

/** Any thrown value as a user-readable message. */
export function messageFrom(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong.";
}
