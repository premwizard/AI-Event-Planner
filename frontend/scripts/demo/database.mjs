import { execFileSync } from "node:child_process";
import { backend, childEnvironment } from "./settings.mjs";

/** Creates the demo database when needed and applies every migration. */
export function prepareDatabase(settings) {
  const env = childEnvironment(settings);
  if (!exists(settings, env)) {
    const server = settings.databaseUrl.replace(/[^/]+$/, "postgres");
    psql(server, 'CREATE DATABASE "event_planner_demo"', env);
  }
  const alembic = ["run", "--project", backend, "--frozen", "alembic", "-c", `${backend}/alembic.ini`];
  execFileSync("uv", [...alembic, "upgrade", "head"], { env, stdio: ["ignore", "ignore", "inherit"] });
}

/** Empties the data but keeps the tables, so a running demo carries on. */
export function emptyDatabase(settings) {
  psql(settings.databaseUrl, "SET client_min_messages = warning; TRUNCATE workspaces CASCADE", childEnvironment(settings));
}

function exists(settings, env) {
  const server = settings.databaseUrl.replace(/[^/]+$/, "postgres");
  const query = "SELECT 1 FROM pg_database WHERE datname = 'event_planner_demo'";
  return psql(server, query, env).trim() === "1";
}

function psql(address, command, env) {
  const args = ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-d", address, "-c", command];
  return execFileSync("psql", args, { env, encoding: "utf8" });
}
