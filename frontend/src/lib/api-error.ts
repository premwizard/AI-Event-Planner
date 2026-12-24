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
    /** True when a change was sent and nobody knows whether it arrived. */
    readonly mayHaveSaved = false,
  ) {
    super(message);
  }
}

interface LostReply {
  /** The request was a change. Sending it again without looking could save it twice. */
  change?: boolean;
}

const CHECK_FIRST = "Your change may have been saved. Check before trying again.";

export function networkError({ change = false }: LostReply = {}): ApiError {
  const advice = change ? CHECK_FIRST : "Check your connection, then try again.";
  return new ApiError(0, "network_error", `No reply from the server. ${advice}`, [], change);
}

export function timeoutError({ change = false }: LostReply = {}): ApiError {
  const advice = change ? CHECK_FIRST : "Please try again.";
  return new ApiError(0, "timeout", `The server took too long to answer. ${advice}`, [], change);
}

/** Something other than the API answered, or its answer cannot be read. */
export function unexpectedReply(status: number, { change = false }: LostReply = {}): ApiError {
  // Turned away, for example for its size, so it never reached the API.
  const unsure = change && !(status >= 400 && status < 500);
  const advice = unsure ? CHECK_FIRST : "Please try again.";
  return new ApiError(status, "unexpected_reply", `The server had a problem. ${advice}`, [], unsure);
}

export function mayHaveSaved(error: unknown): boolean {
  return error instanceof ApiError && error.mayHaveSaved;
}

export function hasCode(error: unknown, code: string): boolean {
  return error instanceof ApiError && error.code === code;
}

/** Safe text for any caught value. Unknown errors may hold technical or private text. */
export function messageFor(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong. Please try again.";
}

/** Opens with a claim such as "Not saved.", unless nobody knows whether that is true. */
export function failureText(claim: string, error: unknown): string {
  return mayHaveSaved(error) ? messageFor(error) : `${claim} ${messageFor(error)}`;
}

/** The API's message about one field of a request body, such as "currency". */
export function fieldMessage(error: unknown, field: string): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  return error.details.find((detail) => detail.field === `body.${field}`)?.message;
}
