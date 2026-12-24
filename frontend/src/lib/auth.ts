/** The login kept in this browser. Only this file knows where it is stored. */

import { PREVIEW_LOGIN } from "./preview";
import { isPreview } from "./settings";

export interface Login {
  token: string;
  userId: string;
  email: string;
}

const KEY = "login";
const listeners = new Set<() => void>();

/** Who is signed in, or null. Call this only in the browser, from effects and event handlers. */
export function getLogin(): Login | null {
  if (isPreview()) return PREVIEW_LOGIN;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Login> | null;
    if (!saved?.token || !saved.userId) return null;
    return { token: saved.token, userId: saved.userId, email: saved.email ?? "" };
  } catch {
    // Something else wrote there. Signing in again replaces it.
    return null;
  }
}

export function saveLogin(login: Login): void {
  localStorage.setItem(KEY, JSON.stringify(login));
  announce();
}

export function clearLogin(): void {
  localStorage.removeItem(KEY);
  announce();
}

/** Also hears about signing in or out in another tab. Returns a function that stops listening. */
export function onLoginChange(listener: () => void): () => void {
  const fromOtherTab = (event: StorageEvent) => {
    // The key is null when a tab clears everything.
    if (event.key === KEY || event.key === null) listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", fromOtherTab);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", fromOtherTab);
  };
}

function announce(): void {
  for (const listener of listeners) listener();
}
