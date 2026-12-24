import {
  ApiError,
  networkError,
  timeoutError,
  unexpectedReply,
  type ErrorDetail,
} from "./api-error";
import type { components } from "./api-types";
import { getLogin } from "./auth";
import { previewError, previewReply } from "./preview";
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
  checkPath(path);
  const { method = "GET", signal, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  if (getSettings().apiUrl === null) return previewReply(path, method) as T;

  const { url, headers } = apiRequest(path, options.body, options.anonymous);
  const isUpload = options.body instanceof FormData;
  const body = isUpload || options.body === undefined ? options.body : JSON.stringify(options.body);

  const lostReply = { change: method !== "GET" && !options.repeatable };
  const timeout = AbortSignal.timeout(timeoutMs);
  const ended = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let status: number;
  let text: string;
  try {
    const response = await fetch(url, { method, headers, body: body as BodyInit | undefined, signal: ended });
    status = response.status;
    text = await response.text();
  } catch (error) {
    // A newer request replaced this one. That is not a failure to show.
    if (signal?.aborted) throw error;
    throw timeout.aborted ? timeoutError(lostReply) : networkError(lostReply);
  }
  return readReply<T>(status, text, lostReply);
}

function checkPath(path: string): void {
  // Without the slash, a path such as "@evil.example" would change which server gets the token.
  if (!path.startsWith("/")) throw new Error(`API path must start with a slash: ${path}`);
}

/** The full address and the headers, with the login. Shared with api-stream.ts. */
export function apiRequest(path: string, body: unknown, anonymous = false) {
  checkPath(path);
  const { apiUrl } = getSettings();
  if (apiUrl === null) throw previewError();
  const headers: Record<string, string> = {};
  if (!anonymous) {
    const login = getLogin();
    if (!login) throw new ApiError(401, "invalid_login", "Sign in again to continue");
    headers.Authorization = `Bearer ${login.token}`;
  }
  // For an upload the browser sets the content type itself, as it must include the part separator.
  if (body !== undefined && !(body instanceof FormData)) headers["Content-Type"] = "application/json";
  return { url: apiUrl + path, headers };
}

/** Turns a finished reply into its value, or throws the API's error. */
export function readReply<T>(status: number, text: string, lostReply: { change: boolean }): T {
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
