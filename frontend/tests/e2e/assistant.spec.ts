import { expect, test } from "@playwright/test";
import { addContract, ask, openAssistant } from "./assistant-helpers";
import { addEvent, dayFromNow, importPastEvents, noSidewaysScroll, signUp } from "./helpers";
import { textPdf } from "./text-pdf";

const QUOTE = ["Green Fork Kitchen", "Dinner for 150 285,000.00", "Total 285,000.00", "Prices include tax"];

test("a contract answers, and only approved suggestions are saved", async ({ page }) => {
  await signUp(page);
  await importPastEvents(page);
  await expect(page.getByRole("heading", { name: "3 events imported" })).toBeVisible();
  await addEvent(page, dayFromNow(60));
  const eventPage = page.url();

  await page.goto(`${eventPage}/quotes/new`);
  await page.getByLabel("Quote file").setInputFiles({
    name: "fork.pdf", mimeType: "application/pdf", buffer: textPdf(QUOTE),
  });
  await page.waitForURL(/\/quotes\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "Confirm quote" }).click();
  await expect(page.getByRole("checkbox", { name: /Green Fork/ })).not.toBeChecked();

  await page.goto(`${eventPage}/documents`);
  await addContract(page);

  // The answer comes with its passage. It is indexed a moment after it was read.
  await page.goto(eventPage);
  let assistant = await openAssistant(page);
  const source = assistant.getByRole("link", { name: "orchard.pdf, page 1" });
  await expect(async () => {
    await ask(assistant, "What is the corkage?");
    await expect(source.last()).toBeVisible({ timeout: 4_000 });
  }).toPass({ timeout: 40_000 });
  await noSidewaysScroll(page);
  await source.last().click();
  await expect(page.locator("mark").filter({ hasText: "Corkage" }).first()).toBeInViewport();

  // Nothing is kept only in the browser: the question and the suggestion survive a reload.
  await page.goto(eventPage);
  assistant = await openAssistant(page);
  await ask(assistant, "Write a message to the caterer");
  const draft = assistant.getByRole("region", { name: "Message to The caterer" });
  await expect(draft).toBeVisible();
  await page.reload();
  assistant = await openAssistant(page);
  await expect(assistant.getByText("What is the corkage?").first()).toBeVisible();
  await draft.getByRole("button", { name: "Edit" }).click();
  await draft.getByRole("textbox", { name: "Message" }).fill("Please confirm 150 guests.");
  await draft.getByRole("button", { name: "Approve" }).click();
  await expect(assistant.getByText("Draft saved.")).toBeVisible();

  await ask(assistant, "Add a task");
  await assistant.getByRole("region", { name: "New task" }).getByRole("button", { name: "Reject" }).click();
  await expect(assistant.getByText("Discarded.")).toBeVisible();

  await ask(assistant, "Help me choose a caterer");
  const choice = assistant.getByRole("region", { name: "Choose Green Fork Kitchen" });
  await choice.getByRole("button", { name: "Approve" }).click();
  await expect(assistant.getByText("Vendor chosen.")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("link", { name: "Green Fork Kitchen" })).toHaveCount(1);
  await expect(page.getByText("Pay the deposit", { exact: true })).toHaveCount(0);
  await page.goto(`${eventPage}/quotes`);
  await page.getByRole("link", { name: "Catering", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: /Green Fork/ })).toBeChecked();
});

test("a busy assistant says so and the question can be asked again", async ({ page }) => {
  await signUp(page);
  await addEvent(page, dayFromNow(60));
  const assistant = await openAssistant(page);
  await ask(assistant, "Are you busy?");
  // Screen readers hear the same words from a hidden line, so look only among the answers.
  const answers = assistant.getByRole("region", { name: "Questions and answers" });
  await expect(answers.getByText("The assistant is busy. Try again shortly.")).toBeVisible();
  await expect(assistant.getByRole("button", { name: "Ask again" })).toBeVisible();
  await expect(assistant.getByRole("button", { name: "Ask", exact: true })).toBeEnabled();
});
