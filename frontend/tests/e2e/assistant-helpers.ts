import { expect, type Locator, type Page } from "@playwright/test";
import { textPdf } from "./text-pdf";

const CONTRACT = [
  "Orchard House hire agreement",
  "",
  "4.1 Payment",
  "The deposit is half of the hire fee.",
  "",
  "4.2 Drinks",
  "Clients may supply wine. Corkage is charged at 600 per bottle.",
];

/** On the Documents screen. Ends when the contract has been read. */
export async function addContract(page: Page) {
  await page.getByRole("button", { name: "Add a document" }).click();
  await page.getByLabel("Document file").setInputFiles({
    name: "orchard.pdf", mimeType: "application/pdf", buffer: textPdf(CONTRACT),
  });
  await expect(page.getByRole("link", { name: "orchard.pdf" })).toBeVisible();
}

/** The margin on a wide screen. On a phone it opens from the bar. */
export async function openAssistant(page: Page): Promise<Locator> {
  const margin = page.getByRole("complementary", { name: "Assistant" });
  const bar = page.getByRole("button", { name: /^Assistant/ });
  await expect(margin.or(bar)).toBeVisible();
  if (await margin.isVisible()) return margin;
  await bar.click();
  return page.getByRole("dialog", { name: "Assistant" });
}

export async function ask(assistant: Locator, question: string) {
  await assistant.getByRole("textbox", { name: "Ask about this event" }).fill(question);
  await assistant.getByRole("button", { name: "Ask", exact: true }).click();
}
