// Runs the whole app with sample data. Ctrl+C stops all of it:
//   npm run demo
// With --built it runs the production build instead, and with --sample-ai stand-ins read the
// uploaded quotes and answer questions. The browser tests use both. Otherwise AI_MODEL and AI_API_KEY decide.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createConnection } from "node:net";
import { PASSWORD, NEW_PLANNER, READY_PLANNER } from "./data.mjs";
import { prepareDatabase } from "./database.mjs";
import { createLogins, seed } from "./seed.mjs";
import { backend, childEnvironment, frontend, readDemoSettings } from "./settings.mjs";

const onWindows = process.platform === "win32";
const START_LIMIT_MS = 60_000;
const NEXT = "node_modules/next/dist/bin/next";
const built = process.argv.includes("--built");
const sampleAi = process.argv.includes("--sample-ai");
const readerModule = sampleAi ? "tests.ai.sample_worker" : "app.jobs.worker";
const apiModule = sampleAi ? "tests.ai.sample_api" : "app.main";
const settings = readDemoSettings();
const children = [];
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  // Each part leads its own process group, so the workers it started stop with it.
  for (const child of children) signalGroup(child, "SIGTERM");
  setTimeout(() => {
    for (const child of children) signalGroup(child, "SIGKILL");
    process.exit(code);
  }, 2_000);
}

function signalGroup(child, signal) {
  if (onWindows) {
    // Windows has no process groups, so this ends the process and all it started.
    if (child.exitCode === null) spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"]);
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    // It had already ended.
  }
}

function run(name, command, args, cwd) {
  const env = childEnvironment(settings);
  const child = spawn(command, args, { cwd, env, detached: !onWindows, stdio: "inherit" });
  children.push(child);
  child.on("error", (error) => {
    console.error(`${name} did not start: ${error.message}`);
    stop(1);
  });
  // Half a demo is confusing, so when one part ends the rest ends too.
  child.on("exit", () => {
    if (!stopping) console.error(`${name} stopped, so the demo is stopping`);
    stop(1);
  });
  return child.pid;
}

function isPortTaken(port) {
  return new Promise((resolve) => {
    const socket = createConnection({ port, host: "127.0.0.1" });
    socket.once("connect", () => resolve(true) || socket.destroy());
    socket.once("error", () => resolve(false));
  });
}

async function waitFor(name, address) {
  const giveUpAt = Date.now() + START_LIMIT_MS;
  while (Date.now() < giveUpAt && !stopping) {
    const response = await fetch(address, { redirect: "manual" }).catch(() => null);
    if (response && response.status < 400) return;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`${name} did not answer at ${address}`);
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => stop(0));

try {
  const { webPort, apiPort, webUrl, apiUrl } = settings;
  for (const port of [webPort, apiPort]) {
    if (await isPortTaken(port)) throw new Error(`Port ${port} is already in use`);
  }
  prepareDatabase(settings);
  if (built) {
    const env = childEnvironment(settings);
    execFileSync(process.execPath, [NEXT, "build"], { cwd: frontend, env, stdio: "inherit" });
  }

  const api = run("API", "uv", [
    "run", "--project", backend, "--frozen",
    "uvicorn", `${apiModule}:create_app`, "--factory", "--host", "127.0.0.1", "--port", String(apiPort),
    // The default loop on Windows does not work with the Postgres driver.
    "--loop", "app.core.event_loop:new_event_loop",
  ], backend);
  const worker = run("Worker", "uv", [
    "run", "--project", backend, "--frozen", "python", "-m", readerModule,
  ], backend); // where .env with the AI key is
  await waitFor("The API", `${apiUrl}/ready`);
  await createLogins(settings);
  const seeded = await seed(settings);
  // Last, because the browser tests begin as soon as the web app answers.
  const web = run("Web app", process.execPath, [
    NEXT, built ? "start" : "dev", "-H", "127.0.0.1", "-p", String(webPort),
  ], frontend);
  await waitFor("The web app", `${webUrl}/sign-in`);

  console.log(`
Demo ready at ${webUrl}
  With data:  ${READY_PLANNER.email}
  Empty:      ${NEW_PLANNER.email}
  Password:   ${PASSWORD}
  API ${apiUrl}
  Process ids: demo ${process.pid}, API ${api}, worker ${worker}, web ${web}
  ${seeded ? "Sample data added" : "Existing data kept. Start again from today: npm run demo:reset"}
`);
} catch (error) {
  console.error(error.message);
  stop(1);
}
