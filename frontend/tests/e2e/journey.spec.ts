import { expect, test } from "@playwright/test";
import { addEvent, dayFromNow, importPastEvents, PASSWORD, signUp } from "./helpers";

test("from a new account to a finished event", async ({ page }) => {
  await signUp(page);

  await importPastEvents(page);
  await expect(page.getByRole("heading", { name: "3 events imported" })).toBeVisible();
  // The same file again adds nothing.
  await importPastEvents(page);
  await expect(page.getByRole("heading", { name: "Nothing new to import" })).toBeVisible();

  // Today, so that it can also be finished.
  await addEvent(page, dayFromNow(0));
  const eventPage = page.url();
  await page.getByRole("navigation", { name: "This event" }).getByRole("link", { name: "Price" }).click();
  await expect(page.getByRole("heading", { name: "Client price" })).toBeVisible();

  // Venue and catering are suggested. Music has no history, so it is asked for.
  await page.getByRole("button", { name: "Add music cost" }).click();
  await expect(page.getByLabel("Music cost")).toBeFocused();
  await page.keyboard.type("50000");
  await page.getByLabel("Venue cost").fill("1,00,000");
  await page.getByLabel("Catering cost").fill("3,00,000");
  // 4,50,000 and the starting markup of 20 percent.
  await expect(page.getByText("Client price 5,40,000")).toBeAttached();
  await page.getByRole("button", { name: "Save client quote" }).click();

  await page.waitForURL("**/quotes/*/print*");
  await expect(page.getByText("5,40,000").first()).toBeVisible();
  // What the vendors cost is not for the client.
  await expect(page.getByText("3,00,000")).toHaveCount(0);
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString("latin1");
  expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(1);

  // The list finds it by its client, and the whole row opens it.
  await page.goto("/events");
  await page.getByLabel("Find an event").fill("meera");
  await page.getByRole("listitem").filter({ hasText: "Meera and Ravi" }).click();
  await page.waitForURL(eventPage);
  await page.getByRole("link", { name: "Complete event" }).click();
  // Three costs and the amount charged. Each press takes its own button away.
  const confirm = page.getByRole("button", { name: /^Confirm/ });
  for (let left = 4; left > 0; left -= 1) {
    await expect(confirm).toHaveCount(left);
    await confirm.first().click();
  }
  await page.getByRole("button", { name: "Complete event" }).click();
  await expect(page.getByRole("link", { name: "Correct these numbers" })).toBeVisible();

  await page.goto("/past-events");
  await expect(page.getByRole("link", { name: "Meera and Ravi" })).toBeVisible();
});

test("an expired login keeps the unsaved price", async ({ page }) => {
  const email = await signUp(page);
  await addEvent(page, dayFromNow(60));
  await page.goto(`${page.url()}/price`);
  await page.getByLabel("Venue cost").fill("91,000");
  // The API no longer knows this token, as after thirty days.
  await page.evaluate(() => {
    const login = JSON.parse(localStorage.getItem("login") ?? "{}");
    localStorage.setItem("login", JSON.stringify({ ...login, token: "expired" }));
  });
  await page.getByLabel("Catering cost").fill("2,00,000");

  await expect(page.getByText("Sign in again to carry on where you were.")).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByLabel("Venue cost")).toHaveValue("91,000");
  await expect(page.getByLabel("Catering cost")).toHaveValue("2,00,000");
});

test("a sheet with mistakes names every row, readable at any width", async ({ page }) => {
  await signUp(page);
  const bad = Array.from({ length: 12 }, (_, row) => `Event ${row},wedding,2025-13-40,none,,,,,,,`);
  await importPastEvents(page, [
    "name,event_type,event_date,guest_count,charged,venue,catering,photography,decor,music,other",
    ...bad,
  ].join("\n"));
  await expect(page.getByRole("heading", { name: "Nothing was imported" })).toBeVisible();
  for (const row of [2, 13]) {
    const text = page.getByText(`Row ${row}`, { exact: true });
    await text.scrollIntoViewIfNeeded();
    await expect(text).toBeInViewport();
  }
});
