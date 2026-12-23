import { ApiError, networkError, timeoutError, type ErrorDetail } from "./api-error";
import type { components } from "./api-types";
import { getAccessToken } from "./auth";
import { getSettings } from "./settings";

export type Schemas = components["schemas"];

export interface ApiOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Sent as JSON, or as an upload when it is FormData. */
  body?: unknown;
  signal?: AbortSignal;
  /** Raise this for uploads, which take longer than other requests. */
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 20_000;

/** Calls the API as the signed-in planner. Every failure is an ApiError, except cancelling. */
export async function apiFetch<T>(path: string, options: ApiOptions = {}): Promise<T> {
  // Without the slash, a path such as "@evil.example" would change which server gets the token.
  if (!path.startsWith("/")) throw new Error(`API path must start with a slash: ${path}`);

  const token = await getAccessToken();
  if (!token) throw new ApiError(401, "invalid_login", "Sign in again to continue");

  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  let body: BodyInit | undefined;
  if (options.body instanceof FormData) {
    // The browser sets the content type itself, as it must include the part separator.
    body = options.body;
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  const url = getSettings().apiUrl + path;
  const { method = "GET", signal, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  const timeout = AbortSignal.timeout(timeoutMs);
  const ended = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let status: number;
  let text: string;
  try {
    const response = await fetch(url, { method, headers, body, signal: ended });
    status = response.status;
    text = await response.text();
  } catch (error) {
    // A newer request replaced this one. That is not a failure to show.
    if (signal?.aborted) throw error;
    throw timeout.aborted ? timeoutError() : networkError();
  }
  return readReply<T>(status, text);
}

function readReply<T>(status: number, text: string): T {
  const ok = status >= 200 && status < 300;
  if (ok && !text) return undefined as T;

  let reply: unknown;
  try {
    reply = JSON.parse(text);
  } catch {
    // A proxy or hosting page answered instead of the API. Its text is not for planners.
    throw unexpectedReply(status);
  }
  if (ok) return reply as T;

  const error = (reply as { error?: Partial<ApiError> & { details?: ErrorDetail[] } })?.error;
  if (!error?.code || !error.message) throw unexpectedReply(status);
  throw new ApiError(status, error.code, error.message, error.details);
}

function unexpectedReply(status: number): ApiError {
  return new ApiError(status, "unexpected_reply", "The server had a problem. Please try again.");
}
