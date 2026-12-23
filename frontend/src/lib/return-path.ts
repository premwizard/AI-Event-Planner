/** Where to go after signing in. The address bar can be edited, so its values are not trusted. */

export const HOME_PATH = "/events";
export const SIGN_IN_PATH = "/sign-in";
export const SETUP_PATH = "/setup";

// Only used to resolve paths. Reserved for examples, so it can never be a real destination.
const BASE = "https://app.invalid";

type SearchValue = string | string[] | null | undefined;

/** Returns a path inside this app, or the home path for anything else. */
export function safeReturnPath(value: SearchValue): string {
  const path = Array.isArray(value) ? value[0] : value;
  if (!path?.startsWith("/") || !URL.canParse(path, BASE)) return HOME_PATH;

  // Resolving first shows what a browser would really open: it drops tabs and reads
  // a backslash as a slash, both of which can hide another site's address.
  const url = new URL(path, BASE);
  const leavesApp = url.origin !== BASE || url.pathname.startsWith("//");
  if (leavesApp || url.pathname === SIGN_IN_PATH) return HOME_PATH;
  return url.pathname + url.search + url.hash;
}

/** `expired` makes sign-in ask again even if the browser still holds the refused login. */
export function signInPath(returnTo: string, { expired = false } = {}): string {
  return withReturn(SIGN_IN_PATH, returnTo, expired ? { expired: "1" } : {});
}

export function setupPath(returnTo: string): string {
  return withReturn(SETUP_PATH, returnTo);
}

export function withReturn(
  path: string,
  returnTo: SearchValue,
  extra: Record<string, string> = {},
): string {
  const next = safeReturnPath(returnTo);
  const query = new URLSearchParams(next === HOME_PATH ? extra : { next, ...extra });
  return query.size > 0 ? `${path}?${query}` : path;
}
