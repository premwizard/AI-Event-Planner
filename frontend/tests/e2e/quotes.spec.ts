import { expect, test, type Page } from "@playwright/test";
import { addEvent, dayFromNow, importPastEvents, noSidewaysScroll, signUp } from "./helpers";
import { textPdf } from "./text-pdf";

const FORK = ["Green Fork Kitchen", "Dinner for 150 285,000.00", "Total 285,000.00", "Prices include tax", "Deposit 50%"];
/** The hall and the dinner are one price, and the total does not match the lines. */
const SAFFRON = "Saffron Table\nWedding package 390,000.00\nDessert table 15,000.00\nTotal 415,000.00";

/** From the upload page to the form with what was read. */
async function reviewOpens(page: Page) {
  await page.waitForURL(/\/quotes\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Check quote" })).toBeVisible();
}

test("two quotes are read, corrected, compared, chosen and priced", async ({ page }) => {
  await signUp(page);
  await importPastEvents(page);
  await expect(page.getByRole("heading", { name: "3 events imported" })).toBeVisible();
  await addEvent(page, dayFromNow(60));
  const eventPage = page.url();
  await page.getByRole("link", { name: "Vendor quotes" }).click();

  // A PDF that is right as it is.
  await page.getByRole("link", { name: "Add a quote" }).click();
  const file = { name: "fork.pdf", mimeType: "application/pdf", buffer: textPdf(FORK) };
  await page.getByLabel("Quote file").setInputFiles(file);
  await reviewOpens(page);
  await expect(page.getByLabel("Vendor")).toHaveValue("Green Fork Kitchen");
  await expect(page.getByLabel("Deposit")).toHaveValue("1,42,500");
  const total = page.getByLabel("Quote total");
  await total.focus();
  await expect(page.locator("mark")).toContainText("Total");
  // The bar with the buttons sticks to the bottom and must not hide the field in use.
  const bar = page.locator(".sticky", { has: page.getByRole("button", { name: "Confirm quote" }) });
  const [field, buttons] = [await total.boundingBox(), await bar.boundingBox()];
  expect(field!.y + field!.height).toBeLessThanOrEqual(buttons!.y);
  await page.getByRole("button", { name: "Confirm quote" }).click();
  await expect(page.getByRole("checkbox", { name: /Green Fork/ })).toBeVisible();

  // Pasted text with a package price and a wrong total.
  await page.getByRole("link", { name: "Add a quote" }).click();
  await page.getByLabel("Quote text").fill(SAFFRON);
  await page.getByRole("button", { name: "Read quote" }).click();
  await reviewOpens(page);
  await expect(page.getByText("Lines are 10,000 under the quote total")).toBeVisible();
  await noSidewaysScroll(page);
  await page.getByRole("button", { name: "Split Wedding package" }).click();
  const purposes = page.getByLabel("What Wedding package pays for");
  await purposes.first().selectOption({ label: "Food" });
  await purposes.last().selectOption({ label: "Hire" });
  const amounts = page.getByLabel("Amount of Wedding package");
  await amounts.first().fill("2,70,000");
  await amounts.last().fill("1,20,000");
  await page.getByRole("button", { name: "Confirm quote" }).click();
  // The total is still wrong, so it is not accepted.
  await expect(page.getByLabel("Quote total")).toBeFocused();
  await page.getByLabel("Quote total").fill("4,05,000");
  await page.getByLabel("Tax", { exact: true }).selectOption({ label: "Included in the lines" });
  await page.getByRole("button", { name: "Confirm quote" }).click();

  // Both are in the comparison, under the categories they pay for.
  await page.waitForURL(/quotes\?category=venue/);
  await expect(page.getByText("of 4,05,000 in all")).toBeVisible();
  await page.getByRole("link", { name: "Catering", exact: true }).click();
  await expect(page.getByRole("checkbox")).toHaveCount(2);
  await expect(page.getByText("Not included")).toHaveCount(1);
  await noSidewaysScroll(page);

  await page.getByRole("checkbox", { name: /Green Fork/ }).check();
  await page.getByRole("checkbox", { name: /Saffron/ }).check();
  await expect(page.getByText("Paid twice: food")).toBeVisible();
  await page.getByRole("checkbox", { name: /Green Fork/ }).uncheck();
  await expect(page.getByText("Paid twice: food")).toHaveCount(0);

  // The chosen package now makes the price: 1,20,000 and 2,85,000, and music by hand.
  await page.getByRole("link", { name: "Review the price" }).click();
  await expect(page.getByText("Saffron Table")).toHaveCount(2);
  await page.getByLabel("Music cost").fill("45,000");
  // 4,50,000 and the starting markup of 20 percent.
  await expect(page.getByText("Client price 5,40,000")).toBeAttached();
  await page.getByRole("button", { name: "Save client quote" }).click();
  await page.waitForURL("**/quotes/*/print*");
  await expect(page.getByText("5,40,000").first()).toBeVisible();
  await expect(page.getByText("Saffron")).toHaveCount(0);

  await page.goto(eventPage);
  await expect(page.getByRole("link", { name: "Saffron Table" })).toHaveCount(2);
});

test("a file that cannot be read says why, and the original can be opened", async ({ page }) => {
  await signUp(page);
  await addEvent(page, dayFromNow(60));
  const eventPage = page.url();
  await page.goto(`${eventPage}/quotes/new`);
  const good = textPdf(FORK);
  const cut = { name: "cut.pdf", mimeType: "application/pdf", buffer: good.subarray(0, good.length - 60) };
  await page.getByLabel("Quote file").setInputFiles(cut);
  await expect(page.getByRole("heading", { name: "This quote was not read" })).toBeVisible();
  await expect(page.getByText("This PDF is damaged")).toBeVisible();

  await page.getByRole("link", { name: "Choose another file" }).click();
  await page.getByLabel("Quote file").setInputFiles({ ...cut, name: "whole.pdf", buffer: good });
  await reviewOpens(page);
  if (test.info().project.name === "desktop") {
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Open the original" }).click();
    expect((await download).suggestedFilename()).toBe("whole.pdf");
  }
  await page.goto(`${eventPage}/quotes`);
  await expect(page.getByRole("link", { name: "See why cut.pdf" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Check Green Fork Kitchen" })).toBeVisible();
});
