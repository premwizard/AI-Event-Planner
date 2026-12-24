import { apiFetch, type Schemas } from "@/lib/api";
import { fieldMessage, hasCode, messageFor } from "@/lib/api-error";
import { clearLogin, saveLogin } from "@/lib/auth";
import { previewError } from "@/lib/preview";
import { clearDrafts } from "@/lib/session";
import { isPreview } from "@/lib/settings";

export type Credentials = Schemas["SignIn"];

const SIGN_OUT_TIMEOUT_MS = 5_000;

export const signIn = (credentials: Credentials) => start("/auth/sign-in", credentials);
export const signUp = (credentials: Credentials) => start("/auth/sign-up", credentials);

async function start(path: string, body: Credentials): Promise<void> {
  const login = await apiFetch<Schemas["LoginOut"]>(path, {
    method: "POST",
    body,
    anonymous: true,
    // A second try signs in again, or says that the account exists.
    repeatable: true,
  });
  saveLogin({ token: login.token, userId: login.user_id, email: login.email });
}

/** Signs out this browser only. The planner's phone stays signed in. */
export async function signOut(): Promise<void> {
  if (isPreview()) throw previewError();
  try {
    await apiFetch("/auth/sign-out", { method: "POST", timeoutMs: SIGN_OUT_TIMEOUT_MS });
  } catch {
    // Leaving a shared computer must work without a connection too. The token is forgotten here.
  }
  clearLogin();
  clearDrafts();
}

/** The message, and the field to show it at when the problem is one answer and not the whole form. */
export function accountProblem(error: unknown): { message: string; field?: "email" | "password" } {
  for (const field of ["email", "password"] as const) {
    const message = fieldMessage(error, field);
    if (message) return { message, field };
  }
  if (hasCode(error, "email_taken")) {
    return { message: "This email already has an account. Sign in instead.", field: "email" };
  }
  return { message: messageFor(error) };
}
