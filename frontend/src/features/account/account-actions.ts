import { AuthError, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { getSupabase } from "@/lib/auth";
import { SETUP_PATH } from "@/lib/return-path";
import { clearDrafts } from "@/lib/session";

export const NEW_PASSWORD_PATH = "/new-password";

export interface Credentials {
  email: string;
  password: string;
}

export async function signIn(credentials: Credentials): Promise<void> {
  const { error } = await getSupabase().auth.signInWithPassword(credentials);
  if (error) throw error;
}

/** Returns false when the planner must first open a link in their email. */
export async function signUp(credentials: Credentials): Promise<boolean> {
  const options = { emailRedirectTo: window.location.origin + SETUP_PATH };
  const { data, error } = await getSupabase().auth.signUp({ ...credentials, options });
  if (error) throw error;
  return data.session !== null;
}

export async function requestPasswordReset(email: string): Promise<void> {
  const redirectTo = window.location.origin + NEW_PASSWORD_PATH;
  const { error } = await getSupabase().auth.resetPasswordForEmail(email, { redirectTo });
  throwOnlyIfOffline(error);
}

export async function resendConfirmation(email: string): Promise<void> {
  const options = { emailRedirectTo: window.location.origin + SETUP_PATH };
  const { error } = await getSupabase().auth.resend({ type: "signup", email, options });
  throwOnlyIfOffline(error);
}

export async function savePassword(password: string): Promise<void> {
  const { error } = await getSupabase().auth.updateUser({ password });
  if (error) throw error;
}

export async function signOut(): Promise<void> {
  // Only this browser. The planner's phone stays signed in.
  const { error } = await getSupabase().auth.signOut({ scope: "local" });
  if (error) throw error;
  clearDrafts();
}

// Limits on sending and failed sends happen only for addresses that have an account, so
// showing them would reveal which addresses do.
function throwOnlyIfOffline(error: AuthError | null): void {
  if (isAuthRetryableFetchError(error) && error.status === 0) throw error;
}

const MESSAGES: Record<string, string> = {
  invalid_credentials: "That email and password do not match.",
  over_request_rate_limit: "Too many tries. Wait a minute, then try again.",
  over_email_send_rate_limit: "Too many emails sent. Wait a few minutes, then try again.",
  email_address_invalid: "That email address cannot be used.",
  user_already_exists: "This account could not be created. If you already have one, sign in.",
  email_exists: "This account could not be created. If you already have one, sign in.",
  signup_disabled: "New accounts are closed at the moment.",
  same_password: "Choose a password you have not used here before.",
  session_not_found: "This link no longer works. Ask for a new one.",
};

const FIELDS: Record<string, "email" | "password"> = {
  email_address_invalid: "email",
  weak_password: "password",
  same_password: "password",
};

/** The message, and the field to show it at when the problem is one answer and not the whole form. */
export function accountProblem(error: unknown) {
  const code = error instanceof AuthError ? (error.code ?? "") : "";
  return { message: accountMessage(error), field: FIELDS[code] };
}

export function accountMessage(error: unknown): string {
  if (isAuthRetryableFetchError(error)) return "No connection. Check it, then try again.";
  if (error instanceof AuthError) {
    // The password rules belong to the login service, so its own words are the accurate ones.
    if (error.code === "weak_password") return error.message;
    return MESSAGES[error.code ?? ""] ?? "That did not work. Please try again.";
  }
  return "Something went wrong. Please try again.";
}
