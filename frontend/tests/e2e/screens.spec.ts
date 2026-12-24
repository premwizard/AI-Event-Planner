import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { addContract, ask, openAssistant } from "./assistant-helpers";
import {
  addEvent, cancelEvent, dayFromNow, importPastEvents, noSidewaysScroll, saveClientQuote, signUp,
} from "./helpers";

/** No accessibility mistakes and no sideways scroll. The picture is for comparing by eye. */
async function check(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  // For a moment after a change of page there is none. A page without a title still fails.
  await expect(page).toHaveTitle(/\S/);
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

test("documents and the assistant are accessible and fit", async ({ page }) => {
  await signUp(page);
  await addEvent(page, dayFromNow(60));
  const eventPage = page.url();
  await page.goto(`${eventPage}/documents`);
  await expect(page.getByRole("button", { name: "Add a document" })).toBeVisible();
  await check(page, "documents-empty");
  await page.getByRole("button", { name: "Add a document" }).click();
  await check(page, "document-new");
  await page.getByRole("button", { name: "Cancel" }).click();
  await addContract(page);
  await check(page, "documents");
  await page.getByRole("link", { name: "orchard.pdf" }).click();
  await expect(page.getByText(/Corkage/).first()).toBeVisible();
  await check(page, "document-text");

  await page.goto(eventPage);
  const assistant = await openAssistant(page);
  await ask(assistant, "Are you busy?");
  await expect(assistant.getByRole("button", { name: "Ask again" })).toBeVisible();
  await check(page, "assistant-busy");
  await ask(assistant, "Write a message to the caterer");
  await assistant.getByRole("button", { name: "Edit" }).last().click();
  await check(page, "assistant-draft");
});

test("closed events are accessible and fit", async ({ page }) => {
  await signUp(page);
  await addEvent(page, dayFromNow(60));
  const eventPage = page.url();
  await page.goto(`${eventPage}/documents`);
  await addContract(page);
  await page.goto(eventPage);
  await saveClientQuote(page);
  await page.goto(eventPage);
  await expect(page.getByRole("link", { name: "Quote 1: 3,00,000" })).toBeVisible();
  await check(page, "event-quoted");
  await cancelEvent(page);
  await expect(page.getByRole("link", { name: "Client quotes" })).toBeVisible();
  await check(page, "event-cancelled");
  await page.getByRole("button", { name: "Delete event" }).click();
  await check(page, "event-delete");
  await page.goto(`${eventPage}/price`);
  await expect(page.getByRole("link", { name: "Quote 1" })).toBeVisible();
  await check(page, "price-closed");
  await page.goto("/past-events");
  await expect(page.getByRole("region", { name: "Cancelled" })).toBeVisible();
  await check(page, "past-events-cancelled");
});
