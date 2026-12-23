import {
  createClient,
  isAuthRetryableFetchError,
  type Session,
  type SupabaseClient,
  type User,
} from "@supabase/supabase-js";
import { networkError } from "./api-error";
import { getSettings } from "./settings";

let client: SupabaseClient | undefined;

/**
 * The login client. supabase-js alone stores and renews the session; nothing here copies it.
 * Call this only in the browser, from effects and event handlers.
 */
export function getSupabase(): SupabaseClient {
  if (!client) {
    const { supabaseUrl, supabaseAnonKey } = getSettings();
    client = createClient(supabaseUrl, supabaseAnonKey);
  }
  return client;
}

/** The current token, renewed first if needed, or null when the planner must sign in. */
export async function getAccessToken(): Promise<string | null> {
  return (await readSession())?.access_token ?? null;
}

export async function getSignedInUser(): Promise<User | null> {
  return (await readSession())?.user ?? null;
}

async function readSession(): Promise<Session | null> {
  const { data, error } = await getSupabase().auth.getSession();
  // The login may still be good, so a lost connection must not send anyone to sign-in.
  if (isAuthRetryableFetchError(error)) throw networkError();
  return data.session;
}
