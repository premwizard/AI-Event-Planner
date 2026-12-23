// Saves a picture of a page as a signed-in planner sees it, using the Chrome on this machine:
//   npm run demo:capture -- /settings settings.png 390 [new@demo.test]
import { chromium } from "@playwright/test";
import { PASSWORD, READY_PLANNER } from "./data.mjs";
import { readDemoSettings } from "./settings.mjs";

const [path = "/events", file = "page.png", width = "1440", email = READY_PLANNER.email] =
  process.argv.slice(2);
const { webUrl } = readDemoSettings();

const browser = await chromium.launch({ channel: "chrome" });
try {
  const viewport = { width: Number(width), height: Number(width) < 760 ? 844 : 900 };
  const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
  page.on("pageerror", (error) => console.error("Page error:", error.message));
  await page.goto(`${webUrl}/sign-in?next=${encodeURIComponent(path)}`);
  // Typing before the page is interactive would be lost.
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => url.pathname !== "/sign-in");
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: file, fullPage: true });
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  console.log(`Saved ${file} from ${page.url()}${extra > 0 ? `, ${extra}px too wide` : ""}`);
} finally {
  await browser.close();
}
