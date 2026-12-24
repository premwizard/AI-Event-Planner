/** Addresses, the demo database and the environment each part of the demo runs with. */
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isLoopback, readPort } from "./safety.mjs";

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
  if (webPort === apiPort) throw new Error("Demo ports must differ");
  return {
    webPort,
    apiPort,
    webUrl: `http://localhost:${webPort}`,
    apiUrl: `http://127.0.0.1:${apiPort}`,
    databaseUrl: checkDatabaseUrl(env.DEMO_DATABASE_URL ?? `postgresql:///${DATABASE}`),
  };
}

/** Passed to child processes. No .env file is written, and these values win over any there is. */
export function childEnvironment(settings, env = process.env) {
  const { webPort, webUrl, apiUrl, databaseUrl } = settings;
  const result = {
    ...env,
    DATABASE_URL: databaseUrl,
    CORS_ORIGINS: `${webUrl},http://127.0.0.1:${webPort}`,
    NEXT_PUBLIC_API_URL: apiUrl,
    NEXT_TELEMETRY_DISABLED: "1",
    PYTHONPATH: backend,
    STORAGE_FOLDER: join(tmpdir(), "event-planner-demo-files"),
    PYTHONDONTWRITEBYTECODE: "1",
  };
  // Postgres tools would let these send the demo to another server.
  for (const name of ["PGHOST", "PGHOSTADDR", "PGPORT", "PGSERVICE", "PGOPTIONS"]) {
    delete result[name];
  }
  return result;
}
