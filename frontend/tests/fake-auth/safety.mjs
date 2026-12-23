/** Keeps test tools away from real services. */

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];
const ADDRESSES = [
  "NEXT_PUBLIC_API_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "AUTH_ISSUER",
  "AUTH_JWKS_URL",
];

export function isLoopback(address) {
  return URL.canParse(address) && LOOPBACK.includes(new URL(address).hostname);
}

/** Throws when the environment looks like a real installation. */
export function refuseProduction(env) {
  if (env.NODE_ENV === "production") {
    throw new Error("The fake login is for tests and does not start with NODE_ENV=production");
  }
  for (const name of ADDRESSES) {
    // Only the name is printed, as the value belongs to a real project.
    if (env[name] && !isLoopback(env[name])) {
      throw new Error(`The fake login does not start while ${name} points at a real service`);
    }
  }
}

export function readPort(env, name, fallback) {
  const port = Number(env[name] ?? fallback);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`${name} must be a port between 1024 and 65535`);
  }
  return port;
}
