import { describe, expect, it } from "vitest";
import { cutPage } from "@/features/documents/source-marks";
import { bodyOf, checkSum, draftOf, firstGap, newLine, parseLineAmount, unreadable } from "@/features/quotes/quote-draft";
import { PURPOSES, readPurpose } from "@/features/quotes/services";
import { itemWith, quoteWith } from "./quote-fakes";

const draft = (changes = {}) => ({ ...draftOf(quoteWith(), "INR"), ...changes });
const line = (amount: string, more = {}) => newLine({ description: "Dinner", purpose: "catering:food", amount, ...more });

describe("the sum of the lines", () => {
  it("is compared with the total to the last digit", () => {
    expect(checkSum(draft())).toEqual({ state: "equal", amount: "145000.00" });
    expect(checkSum(draft({ total: "1,45,000.01" }))).toEqual({ state: "under", amount: "0.01" });
    expect(checkSum(draft({ total: "1,44,000" }))).toEqual({ state: "over", amount: "1000.00" });
    const huge = { lines: [line("9999999999.99"), line("0.01")], total: "10000000000.00" };
    expect(checkSum(draft(huge))).toMatchObject({ state: "equal" });
  });

  it("counts tax only when it comes on top", () => {
    const tax = { tax_amount: "5,000", total: "1,50,000" };
    expect(checkSum(draft({ ...tax, tax_included: "no" })).state).toBe("equal");
    expect(checkSum(draft({ ...tax, tax_included: "yes" })).state).toBe("under");
  });

  it("takes discounts, and asks for what is missing", () => {
    expect(checkSum(draft({ lines: [line("200"), line("-50")], total: "150" })).state).toBe("equal");
    expect(checkSum(draft({ lines: [line("200"), line("")] }))).toEqual({ state: "gap", count: 1 });
    expect(checkSum(draft({ total: "" })).state).toBe("no-total");
    const spare = newLine();
    expect(checkSum(draft({ lines: [...draft().lines, spare] })).state).toBe("equal");
  });
});

describe("what is still wrong", () => {
  it("names the first field that stops confirming", () => {
    expect(firstGap(draft())).toBeNull();
    expect(firstGap(draft({ vendor_name: " " }))?.field).toBe("vendor_name");
    expect(firstGap(draft({ lines: [line("5"), line("5", { purpose: "" })] }))?.field).toBe("items.1.purpose");
    expect(firstGap(draft({ lines: [line("")] }))?.field).toBe("items.0.amount");
    expect(firstGap(draft({ total: "1" }))?.field).toBe("total");
    expect(firstGap(draft({ lines: [newLine()] }))?.field).toBe("items.0");
  });

  it("never sends an unreadable amount as not stated", () => {
    expect(unreadable(draft({ deposit: "4.800" }))?.field).toBe("deposit");
    expect(unreadable(draft({ lines: [line("abc")] }))?.field).toBe("items.0.amount");
    expect(unreadable(draft({ total: "", lines: [line("")] }))).toBeNull();
  });
});

it("sends what the form shows", () => {
  const body = bodyOf(draft({ lines: [...draft().lines, line("-50", { purpose: "" }), newLine()] }), true);
  expect(body).toMatchObject({ vendor_name: "Green Fork", total: "145000.00", expires_on: null, confirm: true });
  expect(body.items).toEqual([
    { id: "i1", category: "catering", service: "food", description: "Dinner", amount: "145000.00" },
    { id: null, category: null, service: null, description: "Dinner", amount: "-50.00" },
  ]);
});

it("reads a minus only at the start", () => {
  expect(["-1,000", "−5", "5-", "--5", ""].map(parseLineAmount)).toEqual(["-1000.00", "-5.00", null, null, null]);
});

it("offers every service with a name of its own", () => {
  const names = PURPOSES.map((purpose) => purpose.label);
  expect(new Set(names).size).toBe(names.length);
  expect(names).toContain("Catering staff");
  expect(readPurpose("music:sound")).toEqual({ category: "music", service: "sound" });
  expect(readPurpose("")).toEqual({ category: null, service: null });
});

it("starts an empty form with one line", () => {
  expect(draftOf(null, "INR").lines).toHaveLength(1);
  expect(draftOf(quoteWith({ items: [itemWith({ category: null, service: null })] }), "INR").lines[0]?.purpose).toBe("");
});

describe("marks in the document", () => {
  const text = "Vendor A\nTotal 50";
  const cut = (sources: Record<string, { page: number; words: string }>) =>
    cutPage(text, 1, sources).map(({ text: words, keys }) => [words, keys.join()]);

  it("cuts the page around the words of each field and loses nothing", () => {
    expect(cut({ total: { page: 1, words: "Total 50" }, vendor: { page: 1, words: "Vendor A" } })).toEqual([
      ["Vendor A", "vendor"], ["\n", ""], ["Total 50", "total"],
    ]);
  });

  it("shares a piece between fields that overlap", () => {
    expect(cut({ a: { page: 1, words: "A\nTotal" }, b: { page: 1, words: "Total 50" } })).toEqual([
      ["Vendor ", ""], ["A\nTotal 50", "a,b"],
    ]);
  });

  it("ignores other pages and words that are not there", () => {
    expect(cut({ a: { page: 2, words: "Total" }, b: { page: 1, words: "Nowhere" } })).toEqual([[text, ""]]);
  });
});
