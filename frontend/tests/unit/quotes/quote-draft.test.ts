import { describe, expect, it } from "vitest";
import { cutPage, type Source } from "@/features/documents/source-marks";
import {
  bodyOf, checkSum, draftOf, fieldOfDetail, firstGap, newLine, parseLineAmount, sameValues, tidied, unreadable,
} from "@/features/quotes/quote-draft";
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

  it("leaves out a tax amount that is no longer shown", () => {
    const hidden = draft({ tax_included: "unknown", tax_amount: "5,000" });
    expect(checkSum(hidden).state).toBe("equal");
    expect(bodyOf(hidden, true).tax_amount).toBeNull();
    const unclear = draft({ tax_included: "unknown", tax_amount: "4.800" });
    expect([firstGap(unclear), unreadable(unclear)]).toEqual([null, null]);
  });

  it("shows a tax amount that the API counts although nobody said how", () => {
    const quote = quoteWith({ tax_included: "unknown", tax_amount: "5000.00", total: "150000.00" });
    expect(draftOf(quote, "INR").tax_included).toBe("no");
    expect(checkSum(draftOf(quote, "INR")).state).toBe("equal");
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

  it("refuses amounts that the API has no room for", () => {
    const large = "This amount is too large";
    expect(firstGap(draft({ deposit: "1,00,00,00,00,000" }))).toEqual({ field: "deposit", message: large });
    expect(unreadable(draft({ lines: [line("-10000000000")] }))).toEqual({ field: "items.0.amount", message: large });
    expect(unreadable(draft({ total: "9999999999.99" }))).toBeNull();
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

it("sends the tax amount that is shown", () => {
  expect(bodyOf(draft({ tax_included: "no", tax_amount: "5,000" }), true)).toMatchObject({
    tax_included: "no", tax_amount: "5000.00",
  });
});

it("finds the row that the API means, because empty rows are not sent", () => {
  const lines = [newLine(), line("5"), newLine(), line("6")];
  const typed = draft({ lines });
  expect(["items.1", "body.items.0.amount", "body.items.1.description", "body.items", "body.total"].map((name) =>
    fieldOfDetail(typed, name))).toEqual(["items.3", "items.1.amount", "items.3", "items", "total"]);
});

it("tells a change from another way of writing the same", () => {
  const typed = draft();
  expect(sameValues(typed, draftOf(quoteWith(), "INR"))).toBe(true);
  expect(sameValues(typed, { ...typed, lines: [...typed.lines, newLine()] })).toBe(true);
  expect(sameValues(typed, { ...typed, terms: "Final" })).toBe(false);
  expect(sameValues(typed, { ...typed, lines: [line("145000", { purpose: "" })] })).toBe(false);
  expect(tidied({ ...typed, deposit: "100000", total: "x" }, "INR")).toMatchObject({ deposit: "1,00,000", total: "x" });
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
  const cut = (sources: Record<string, Source>, from = text) =>
    cutPage(from, 1, sources).map(({ text: words, keys }) => [words, keys.join()]);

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

  it("takes whole words and whole numbers first", () => {
    const page = "Subtotal 400.00\nTotal 400.00\n1,44,800.00\n4,800.00";
    const total = cut({ total: { page: 1, words: "Total 400.00" } }, page.replace("Subtotal", "SubTotal"));
    expect(total[0]).toEqual(["SubTotal 400.00\n", ""]);
    expect(cut({ a: { page: 1, words: "4,800.00" } }, page)[0]).toEqual(["Subtotal 400.00\nTotal 400.00\n1,44,800.00\n", ""]);
    // Better than nothing when no whole word is there.
    expect(cut({ a: { page: 1, words: "endor" } })[1]).toEqual(["endor", "a"]);
  });

  it("gives a line that repeats earlier words its own place", () => {
    const page = "Staff 200\nBar\nStaff 200";
    const words = { page: 1, words: "Staff 200" };
    expect(cut({ one: words, two: { ...words, nth: 1 } }, page)).toEqual([
      ["Staff 200", "one"], ["\nBar\n", ""], ["Staff 200", "two"],
    ]);
    // Both halves of a split line come from the only place there is.
    expect(cut({ one: words, two: { ...words, nth: 1 } }, "Staff 200")).toEqual([["Staff 200", "one,two"]]);
  });
});
