import { defineConfig } from "@playwright/test";
import { readDemoSettings } from "./scripts/demo/settings.mjs";

// The demo without its sample planner: every test makes an account of its own.
const { webUrl } = readDemoSettings();

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  expect: { timeout: 10_000 },
  // Keeps the run usable on a machine with little memory.
  workers: 2,
  fullyParallel: true,
  reporter: "list",
  use: {
    baseURL: webUrl,
    // The Chrome on this machine, so no browser has to be downloaded.
    channel: "chrome",
    locale: "en-GB",
    reducedMotion: "reduce",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  ],
  webServer: {
    command: "node scripts/demo/start.mjs --built --sample-ai",
    url: `${webUrl}/sign-in`,
    // A demo that is already running is used as it is.
    reuseExistingServer: true,
    timeout: 240_000,
    // Lets the demo stop its own API, worker and web app. Otherwise they keep running.
    gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
  },
});
