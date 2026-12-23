export interface ErrorDetail {
  field?: string;
  message?: string;
  [key: string]: unknown;
}

/** Any failed request. `message` is always safe to show. `status` is 0 when no reply arrived. */
export class ApiError extends Error {
  name = "ApiError";

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: ErrorDetail[] = [],
  ) {
    super(message);
  }
}

export function networkError(): ApiError {
  const message = "No reply from the server. Check your connection, then try again.";
  return new ApiError(0, "network_error", message);
}

export function timeoutError(): ApiError {
  return new ApiError(0, "timeout", "The server took too long to answer. Please try again.");
}

export function hasCode(error: unknown, code: string): boolean {
  return error instanceof ApiError && error.code === code;
}

/** Safe text for any caught value. Unknown errors may hold technical or private text. */
export function messageFor(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Please try again.";
}

/** The API's message about one field of a request body, such as "currency". */
export function fieldMessage(error: unknown, field: string): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  return error.details.find((detail) => detail.field === `body.${field}`)?.message;
}
