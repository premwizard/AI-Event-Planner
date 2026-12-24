import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addEvent, dayFromNow, importPastEvents, noSidewaysScroll, signUp } from "./helpers";

/** No accessibility mistakes and no sideways scroll. The picture is for comparing by eye. */
async function check(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  const { project } = test.info();
  await page.screenshot({ path: `test-results/screens/${project.name}-${name}.png`, fullPage: true });
  await noSidewaysScroll(page);
  const { violations } = await new AxeBuilder({ page }).analyze();
  const found = violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join(" ")}`);
  expect.soft(found, name).toEqual([]);
}

test("every screen is accessible and fits", async ({ page }) => {
  await page.goto("/sign-in");
  await check(page, "sign-in");
  await signUp(page);
  await check(page, "events-empty");
  await page.goto("/past-events");
  await check(page, "past-events-empty");
  await page.goto("/past-events/import");
  await check(page, "import");
  await importPastEvents(page);
  await expect(page.getByRole("heading", { name: "3 events imported" })).toBeVisible();
  await check(page, "import-result");
  await page.goto("/past-events");
  await expect(page.getByRole("link", { name: "Khan wedding" })).toBeVisible();
  await check(page, "past-events");
  await page.goto("/past-events/new");
  await check(page, "past-event-new");
  await page.goto("/events/new");
  await page.getByRole("button", { name: "Add event" }).click();
  await check(page, "event-new-problems");

  await addEvent(page, dayFromNow(0));
  const eventPage = page.url();
  await check(page, "event");
  await page.goto("/events");
  await expect(page.getByRole("link", { name: /Meera and Ravi/ }).first()).toBeVisible();
  await check(page, "events");
  await page.goto(`${eventPage}/price`);
  await expect(page.getByLabel("Music cost")).toBeVisible();
  await check(page, "price-gap");
  await page.getByLabel("Music cost").fill("50,000");
  await page.getByRole("button", { name: "Save client quote" }).click();
  await page.waitForURL("**/quotes/*/print*");
  await expect(page.getByText("Asha Events").first()).toBeVisible();
  await check(page, "quote");
  await page.goto(`${eventPage}/quotes`);
  await expect(page.getByText(/No venue quotes to compare yet/)).toBeVisible();
  await check(page, "quotes-empty");
  for (const [name, price] of [["Green Fork", "285,000.00"], ["Saffron", "310,000.00"]]) {
    await page.goto(`${eventPage}/quotes/new`);
    await page.getByLabel("Quote text").fill(`${name}\nDinner ${price}\nTotal ${price}\nDeposit 50%`);
    if (name === "Saffron") await check(page, "quote-new");
    await page.getByRole("button", { name: "Read quote" }).click();
    await expect(page.getByRole("heading", { name: "Check quote" })).toBeVisible();
    await page.getByLabel("Quote total").focus();
    await check(page, "quote-review");
    await page.getByRole("button", { name: "Confirm quote" }).click();
    await expect(page.getByRole("checkbox", { name: new RegExp(name ?? "") })).toBeVisible();
  }
  await page.getByRole("checkbox", { name: /Saffron/ }).check();
  await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
  await check(page, "quote-comparison");
  await page.goto(`${eventPage}/quotes/type`);
  await page.getByRole("button", { name: "Confirm quote" }).click();
  await check(page, "quote-type-problems");
  await page.goto(`${eventPage}#complete`);
  await expect(page.getByRole("heading", { name: "What did it cost?" })).toBeVisible();
  await check(page, "complete");
  await page.goto("/settings");
  await expect(page.getByLabel("Business name")).toBeVisible();
  await check(page, "settings");
  await page.goto("/events/not-an-event");
  await expect(page.getByRole("heading", { name: "No such event" })).toBeVisible();
  await check(page, "event-missing");
});
