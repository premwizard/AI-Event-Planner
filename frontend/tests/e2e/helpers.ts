import { expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

export const PASSWORD = "correct horse battery";

/** Three weddings close in size to the test event, so venue and catering get suggestions. */
export const PAST_EVENTS = [
  "name,event_type,event_date,guest_count,charged,venue,catering,photography,decor,music,other",
  'Sharma wedding,wedding,2025-02-10,120,"4,20,000",100000,240000,,,,',
  'Iyer wedding,wedding,2025-11-22,160,"5,60,000",120000,352000,,,,',
  'Khan wedding,wedding,2026-01-18,180,"6,60,000",150000,378000,,,,',
].join("\n");

/** The browser's own day, written as a date field takes it. */
export function dayFromNow(days: number): string {
  const day = new Date();
  day.setHours(12, 0, 0, 0);
  day.setDate(day.getDate() + days);
  const two = (part: number) => String(part).padStart(2, "0");
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}

/** Creates an account and its business through the real screens. Returns the email. */
export async function signUp(page: Page): Promise<string> {
  const email = `${randomUUID()}@example.test`;
  await page.goto("/events");
  await page.getByRole("link", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Create account" })).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Business name").fill("Asha Events");
  await page.getByLabel("Currency").selectOption("INR");
  await page.getByRole("button", { name: "Open my events" }).click();
  await expect(page.getByRole("heading", { name: "Which day comes first?" })).toBeVisible();
  return email;
}

export async function importPastEvents(page: Page, text = PAST_EVENTS): Promise<void> {
  await page.goto("/past-events/import");
  const file = { name: "past.csv", mimeType: "text/csv", buffer: Buffer.from(text) };
  await page.getByLabel("CSV file").setInputFiles(file);
  await page.getByRole("button", { name: "Import events" }).click();
}

/** Adds a wedding for 150 guests that needs venue, catering and music. Ends on its page. */
export async function addEvent(page: Page, date: string): Promise<void> {
  await page.goto("/events/new");
  await page.getByLabel("Event name").fill("Meera and Ravi");
  await page.getByLabel("Client name").fill("Meera");
  await page.getByLabel("Type").selectOption("wedding");
  await page.getByLabel("Date").fill(date);
  await page.getByLabel("Guests").fill("150");
  for (const name of ["Venue", "Catering", "Music"]) {
    await page.getByRole("checkbox", { name }).setChecked(true, { force: true });
  }
  for (const name of ["Photography", "Decor", "Other"]) {
    await page.getByRole("checkbox", { name }).setChecked(false, { force: true });
  }
  await page.getByRole("button", { name: "Add event" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Meera and Ravi" })).toBeVisible();
}

/** On the page of an event from addEvent. Types its three costs and ends on the saved quote. */
export async function saveClientQuote(page: Page): Promise<void> {
  await page.goto(`${page.url()}/price`);
  await page.getByLabel("Venue cost").fill("1,00,000");
  await page.getByLabel("Catering cost").fill("1,00,000");
  await page.getByLabel("Music cost").fill("50,000");
  await page.getByRole("button", { name: "Save client quote" }).click();
  await page.waitForURL("**/quotes/*/print*");
}

/** On the event's own page, and stays there. */
export async function cancelEvent(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Cancel event" }).click();
  const question = page.getByRole("group", { name: /This is final/ });
  await question.getByRole("button", { name: "Cancel event" }).click();
  await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
}

export async function noSidewaysScroll(page: Page): Promise<void> {
  // Not innerWidth, which grows with a page that is too wide on a phone.
  const extra = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth - clientWidth;
  });
  expect(extra, `${page.url()} is ${extra}px too wide`).toBeLessThanOrEqual(0);
}
