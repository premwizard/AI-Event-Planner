import { expect, test } from "@playwright/test";
import { addEvent, cancelEvent, dayFromNow, noSidewaysScroll, saveClientQuote, signUp } from "./helpers";

test("a cancelled event is found under Past events and deleted", async ({ page }) => {
  await signUp(page);
  await addEvent(page, dayFromNow(60));
  await cancelEvent(page);

  await page.goto("/past-events");
  const cancelled = page.getByRole("region", { name: "Cancelled" });
  await cancelled.getByRole("link", { name: "Meera and Ravi" }).click();
  await page.getByRole("button", { name: "Delete event" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete Meera and Ravi?" });
  await expect(dialog).toContainText("documents with their files");
  await dialog.getByRole("button", { name: "Delete event" }).click();

  await page.waitForURL("**/past-events");
  await expect(page.getByRole("heading", { name: "Start with what you have done" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Meera and Ravi" })).toHaveCount(0);
});

test("a client quote stays beside the live price, and keeps a cancelled event", async ({ page }) => {
  await signUp(page);
  await addEvent(page, dayFromNow(60));
  const eventPage = page.url();
  await saveClientQuote(page);
  // 2,50,000 and the starting markup of 20 percent.
  await page.goto(eventPage);
  await expect(page.getByRole("link", { name: "Quote 1: 3,00,000" })).toBeVisible();
  await noSidewaysScroll(page);

  await cancelEvent(page);
  await page.getByRole("button", { name: "Delete event" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete event" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "See the client quotes" }).click();
  await expect(page.getByRole("heading", { name: "Client quotes" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Quote 1" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save client quote" })).toHaveCount(0);
  await expect(page.getByLabel("Venue cost")).toHaveCount(0);
});
