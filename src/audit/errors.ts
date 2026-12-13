/** A rule violation that maps to an HTTP response with a stable error code. */
export class AuditError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    /** For 429 responses: how long the caller should wait, sent as the Retry-After header. */
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "AuditError";
  }
}

export const forbidden = (message: string) => new AuditError(403, "forbidden", message);
export const notFound = (message = "Not found.") => new AuditError(404, "not_found", message);
export const invalid = (message: string) => new AuditError(400, "invalid_request", message);
export const conflict = (code: string, message: string) => new AuditError(409, code, message);

export class StaleWriteError extends Error {
  constructor() {
    super("The record changed while it was being updated.");
    this.name = "StaleWriteError";
  }
}
