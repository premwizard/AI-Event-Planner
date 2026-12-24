/** The one place that reads public settings. Values come from frontend/.env.local. */

export interface Settings {
  /** Null while the app is not connected to an API. It then runs as a preview. */
  apiUrl: string | null;
}

type Environment = Record<string, string | undefined>;

/** Never fails: an unfinished setup must still show the screens. */
export function readSettings(env: Environment): Settings {
  const value = env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "") ?? "";
  return { apiUrl: isWebAddress(value) ? value : null };
}

function isWebAddress(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
}

export function getSettings(): Settings {
  // Next.js replaces this exact name while building; looking it up by variable would fail.
  return readSettings({ NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL });
}

export function isPreview(): boolean {
  return getSettings().apiUrl === null;
}
