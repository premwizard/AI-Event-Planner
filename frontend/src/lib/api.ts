import {
  ApiError,
  networkError,
  timeoutError,
  unexpectedReply,
  type ErrorDetail,
} from "./api-error";
import type { components } from "./api-types";
import { getLogin } from "./auth";
import { previewReply } from "./preview";
import { getSettings } from "./settings";

export type Schemas = components["schemas"];

export interface ApiOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Sent as JSON, or as an upload when it is FormData. */
  body?: unknown;
  signal?: AbortSignal;
  /** Raise this for uploads, which take longer than other requests. */
  timeoutMs?: number;
  /** For signing in and up, which happen before there is a login to send. */
  anonymous?: boolean;
  /**
   * For requests that are not a GET but do no harm when sent twice, such as a preview. After a
   * lost reply the planner is then asked to try again, not to check what was saved.
   */
  repeatable?: boolean;
}

const DEFAULT_TIMEOUT_MS = 20_000;

/** Calls the API as the signed-in planner. Every failure is an ApiError, except cancelling. */
export async function apiFetch<T>(path: string, options: ApiOptions = {}): Promise<T> {
  // Without the slash, a path such as "@evil.example" would change which server gets the token.
  if (!path.startsWith("/")) throw new Error(`API path must start with a slash: ${path}`);

  const { apiUrl } = getSettings();
  const { method = "GET", signal, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  if (apiUrl === null) return previewReply(path, method) as T;

  const headers: Record<string, string> = {};
  if (!options.anonymous) {
    const login = getLogin();
    if (!login) throw new ApiError(401, "invalid_login", "Sign in again to continue");
    headers.Authorization = `Bearer ${login.token}`;
  }
  let body: BodyInit | undefined;
  if (options.body instanceof FormData) {
    // The browser sets the content type itself, as it must include the part separator.
    body = options.body;
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  const lostReply = { change: method !== "GET" && !options.repeatable };
  const timeout = AbortSignal.timeout(timeoutMs);
  const ended = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let status: number;
  let text: string;
  try {
    const response = await fetch(apiUrl + path, { method, headers, body, signal: ended });
    status = response.status;
    text = await response.text();
  } catch (error) {
    // A newer request replaced this one. That is not a failure to show.
    if (signal?.aborted) throw error;
    throw timeout.aborted ? timeoutError(lostReply) : networkError(lostReply);
  }
  return readReply<T>(status, text, lostReply);
}

function readReply<T>(status: number, text: string, lostReply: { change: boolean }): T {
  const ok = status >= 200 && status < 300;
  if (ok && !text) return undefined as T;

  let reply: unknown;
  try {
    reply = JSON.parse(text);
  } catch {
    // A proxy or hosting page answered instead of the API. Its text is not for planners.
    throw unexpectedReply(status, lostReply);
  }
  if (ok) return reply as T;

  const error = (reply as { error?: Partial<ApiError> & { details?: ErrorDetail[] } })?.error;
  if (!error?.code || !error.message) throw unexpectedReply(status, lostReply);
  throw new ApiError(status, error.code, error.message, error.details);
}
