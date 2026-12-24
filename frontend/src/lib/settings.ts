/** The one place that reads public settings. Values come from frontend/.env.local. */

export interface Settings {
  apiUrl: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
}

export class SettingsError extends Error {
  name = "SettingsError";
}

type Environment = Record<string, string | undefined>;

export function readSettings(env: Environment): Settings {
  const problems: string[] = [];

  function text(name: string): string {
    const value = env[name]?.trim() ?? "";
    if (!value) problems.push(`${name} is missing`);
    return value;
  }

  function address(name: string): string {
    const value = text(name).replace(/\/+$/, "");
    if (value && !isWebAddress(value)) problems.push(`${name} must be an http or https address`);
    return value;
  }

  function publicKey(name: string): string {
    const value = text(name);
    if (isSecretKey(value)) problems.push(`${name} is a secret key. Use the public one`);
    return value;
  }

  const settings = {
    apiUrl: address("NEXT_PUBLIC_API_URL"),
    supabaseUrl: address("NEXT_PUBLIC_SUPABASE_URL"),
    supabaseAnonKey: publicKey("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  };
  // Every problem is named at once, so setting up does not take one restart per mistake.
  if (problems.length > 0) throw new SettingsError(problems.join(". "));
  return settings;
}

function isWebAddress(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
}

/** Every visitor can read this setting, and a secret key would open the whole database to them. */
export function isSecretKey(key: string): boolean {
  if (key.startsWith("sb_secret_")) return true;
  // The older keys are tokens that name their role in the middle part.
  const claims = key.split(".")[1]?.replaceAll("-", "+").replaceAll("_", "/");
  try {
    return claims ? JSON.parse(atob(claims)).role === "service_role" : false;
  } catch {
    return false;
  }
}

let settings: Settings | undefined;

// Read on first use, not on import, so the app can be built without real accounts.
export function getSettings(): Settings {
  // Next.js replaces these exact names while building; looking them up by variable would fail.
  settings ??= readSettings({
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  return settings;
}
