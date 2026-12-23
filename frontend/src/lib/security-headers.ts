/** Limits on what a page may load and talk to, so injected code could do little harm. */

import { readSettings, SettingsError } from "./settings";

type Environment = Record<string, string | undefined>;

export function headerRules(env: Environment, development: boolean) {
  const source = "/:path*";
  const rules: { source: string; has?: HttpsOnly; headers: { key: string; value: string }[] }[] = [
    {
      source,
      headers: [
        { key: "Content-Security-Policy", value: contentSecurityPolicy(env, development) },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "same-origin" },
      ],
    },
  ];
  if (!development) {
    rules.push({
      source,
      // Hosting services set this header. Without https there is nothing to insist on.
      has: [{ type: "header", key: "x-forwarded-proto", value: "https" }],
      headers: [{ key: "Strict-Transport-Security", value: "max-age=31536000" }],
    });
  }
  return rules;
}

type HttpsOnly = [{ type: "header"; key: string; value: string }];

export function contentSecurityPolicy(env: Environment, development: boolean): string {
  const connect = ["'self'", ...serviceOrigins(env)];
  // Next.js starts each page with inline scripts that hold its data. Allowing only those needs a
  // new code on every request, which would stop pages from being built ahead of time.
  const script = ["'self'", "'unsafe-inline'"];
  if (development) {
    // React's error overlay uses eval, and saved files arrive over a web socket.
    script.push("'unsafe-eval'");
    connect.push("ws://localhost:*", "ws://127.0.0.1:*");
  }
  return [
    "default-src 'self'",
    `script-src ${script.join(" ")}`,
    // Positions on the time axis and Radix's scroll lock are inline styles.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src ${connect.join(" ")}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function serviceOrigins(env: Environment): string[] {
  try {
    const { apiUrl, supabaseUrl } = readSettings(env);
    return [new URL(apiUrl).origin, new URL(supabaseUrl).origin];
  } catch (error) {
    // The app explains missing settings on the page, so the build must not stop here.
    if (error instanceof SettingsError) return [];
    throw error;
  }
}
