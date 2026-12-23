/** Addresses, the demo database and the environment each part of the demo runs with. */
import { fileURLToPath } from "node:url";
import { PUBLIC_KEY } from "../../tests/fake-auth/server.mjs";
import { isLoopback, readPort } from "../../tests/fake-auth/safety.mjs";

export const frontend = fileURLToPath(new URL("../..", import.meta.url));
export const backend = fileURLToPath(new URL("../../../backend", import.meta.url));

const DATABASE = "event_planner_demo";

/** The demo empties its database, so it accepts exactly one name, on this machine only. */
export function checkDatabaseUrl(address) {
  const url = URL.canParse(address) ? new URL(address) : null;
  const local = url && (url.hostname === "" || isLoopback(`http://${url.host}`));
  // A query can name another database or server, so none is allowed.
  if (!local || url.protocol !== "postgresql:" || url.pathname !== `/${DATABASE}` || url.search) {
    throw new Error(`DEMO_DATABASE_URL must be the local database ${DATABASE}`);
  }
  return address;
}

export function readDemoSettings(env = process.env) {
  const webPort = readPort(env, "DEMO_WEB_PORT", 3100);
  const apiPort = readPort(env, "DEMO_API_PORT", 8100);
  const authPort = readPort(env, "DEMO_AUTH_PORT", 9100);
  if (new Set([webPort, apiPort, authPort]).size < 3) throw new Error("Demo ports must differ");
  return {
    webPort,
    apiPort,
    authPort,
    webUrl: `http://localhost:${webPort}`,
    apiUrl: `http://127.0.0.1:${apiPort}`,
    authUrl: `http://127.0.0.1:${authPort}`,
    databaseUrl: checkDatabaseUrl(env.DEMO_DATABASE_URL ?? `postgresql:///${DATABASE}`),
  };
}

/** Passed to child processes. No .env file is written, and these values win over any there is. */
export function childEnvironment(settings, env = process.env) {
  const { webPort, webUrl, apiUrl, authUrl, databaseUrl } = settings;
  const result = {
    ...env,
    DATABASE_URL: databaseUrl,
    CORS_ORIGINS: `${webUrl},http://127.0.0.1:${webPort}`,
    AUTH_ISSUER: `${authUrl}/auth/v1`,
    AUTH_JWKS_URL: `${authUrl}/auth/v1/.well-known/jwks.json`,
    AUTH_AUDIENCE: "authenticated",
    NEXT_PUBLIC_API_URL: apiUrl,
    NEXT_PUBLIC_SUPABASE_URL: authUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: PUBLIC_KEY,
    NEXT_TELEMETRY_DISABLED: "1",
    PYTHONPATH: backend,
    PYTHONDONTWRITEBYTECODE: "1",
  };
  // Postgres tools would let these send the demo to another server.
  for (const name of ["PGHOST", "PGHOSTADDR", "PGPORT", "PGSERVICE", "PGOPTIONS"]) {
    delete result[name];
  }
  return result;
}
