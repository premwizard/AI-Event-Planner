import { describe, expect, it } from "vitest";
import { draftOf, type QuoteDraft } from "@/features/quotes/quote-draft";
import { conflictWords, mergeDrafts } from "@/features/quotes/quote-merge";
import { quoteWith } from "./quote-fakes";

const first = draftOf(quoteWith({ tax_included: "no" }), "INR");
const line = { ...first.lines[0]!, amount: "1" };
const words = (mine: Partial<QuoteDraft>, newest: Partial<QuoteDraft>) =>
  conflictWords(first, { ...first, ...mine }, { ...first, ...newest });

describe("tax", () => {
  it("is one value with its amount, whichever part was changed", () => {
    const newest: QuoteDraft = { ...first, tax_included: "unknown", tax_amount: "", notes: "Theirs" };
    expect(mergeDrafts(first, { ...first, tax_amount: "500" }, newest)).toMatchObject({
      tax_included: "no", tax_amount: "500", notes: "Theirs",
    });
    const theirs: QuoteDraft = { ...first, tax_amount: "700" };
    expect(mergeDrafts(first, { ...first, tax_included: "yes" }, theirs)).toMatchObject({
      tax_included: "yes", tax_amount: "",
    });
    expect(mergeDrafts(first, { ...first, deposit: "5" }, theirs)).toMatchObject({
      tax_included: "no", tax_amount: "700", deposit: "5",
    });
  });
});

describe("the notice", () => {
  it("names each field that both changed, in one sentence", () => {
    expect(words({ deposit: "5" }, { deposit: "7" })).toBe(
      "The deposit was changed there too. If you keep your changes, yours replaces it.",
    );
    expect(words({ notes: "a" }, { notes: "b" })).toBe(
      "The notes were changed there too. If you keep your changes, yours replace them.",
    );
    expect(
      words(
        { lines: [line], deposit: "5", tax_amount: "1", expires_on: "2027-01-01" },
        { lines: [], deposit: "7", tax_included: "yes", expires_on: "2027-01-02" },
      ),
    ).toBe(
      "The lines, tax, deposit and end of the offer were changed there too. If you keep your changes, yours replace them.",
    );
  });

  it("says nothing when they changed other fields, or made the same change", () => {
    expect(words({ notes: "a" }, { deposit: "7" })).toBe("");
    expect(words({ notes: "a" }, { notes: "a" })).toBe("");
  });

  it("names the currency that amounts would land in", () => {
    expect(words({ deposit: "5" }, { currency: "USD" })).toBe(
      "The currency was changed there, so the amounts you typed would be in USD.",
    );
    expect(words({ currency: "USD" }, { total: "9" })).toBe(
      "Amounts were changed there, and would be in USD, the currency you chose.",
    );
    expect(words({ notes: "a" }, { currency: "USD" })).toBe("");
    // Both picked one: the planner's stays, and is named with the others.
    expect(words({ deposit: "5", currency: "EUR" }, { currency: "USD" })).toBe(
      "The currency was changed there too. If you keep your changes, yours replaces it.",
    );
  });
});
