import { describe, expect, it } from "vitest";
import { checkCompletion, startDraft, suggestCharge, typeCost } from "@/features/event-workspace/completion-draft";
import { leftOut, priceCertainty } from "@/features/event-workspace/ledger-words";
import { formatMoney } from "@/lib/money";
import type { Category } from "@/lib/event-names";
import { lineWith, priceWith } from "../helpers/event-fakes";

const format = (amount: string) => formatMoney(amount, "INR", { symbol: false });
const needed: Category[] = ["catering", "venue"];

describe("completion draft", () => {
  it("starts from the price, as suggestions only", () => {
    const draft = startDraft(needed, priceWith(), format);
    expect(draft).toEqual({
      venue: { text: "1,45,000", suggested: true },
      catering: { text: "7,560", suggested: true },
    });
    const { body, problems } = checkCompletion({ ...draft, charged: suggestCharge(null, priceWith(), format) }, needed);
    expect(body).toBeUndefined();
    expect(Object.keys(problems)).toEqual(["venue", "catering", "charged"]);
  });

  it("starts blank where there is no price, and never with zero", () => {
    const gap = priceWith({ lines: [lineWith({ amount: null, basis: "missing" })], total: null });
    expect(startDraft(["venue"], gap, format)).toEqual({
      venue: { text: "", suggested: false },
    });
    expect(startDraft(["venue"], undefined, format).venue).toEqual({ text: "", suggested: false });
  });

  it("suggests what the client was last quoted, and the live price only without a quote", () => {
    const blank = { text: "", suggested: false };
    expect(suggestCharge({ total: "230454.00" }, priceWith(), format)).toEqual({ text: "2,30,454", suggested: true });
    expect(suggestCharge(null, priceWith(), format)).toEqual({ text: "1,83,072", suggested: true });
    expect(suggestCharge(null, priceWith({ total: null }), format)).toEqual(blank);
    // The quotes did not load, so the live price could be the wrong amount.
    expect(suggestCharge(undefined, priceWith(), format)).toEqual(blank);
  });

  it("takes typing as a real amount, but not tidying up", () => {
    const suggestion = { text: "7560", suggested: true };
    expect(typeCost(suggestion, "7,560")).toEqual({ text: "7,560", suggested: true });
    expect(typeCost(suggestion, "7,56")).toEqual({ text: "7,56", suggested: false });
  });

  it("sends confirmed costs in the API's form and leaves blank extras out", () => {
    const real = (text: string) => ({ text, suggested: false });
    const draft = { venue: real("1,45,000"), catering: real("0"), music: real(" "), charged: real("200,000.5") };
    expect(checkCompletion(draft, needed)).toEqual({
      body: { charged_amount: "200000.50", costs: { venue: "145000.00", catering: "0.00" } },
      problems: {},
    });
  });

  it("asks about what is blank or unreadable", () => {
    const draft = {
      venue: { text: "", suggested: false },
      music: { text: "4.800", suggested: false },
      charged: { text: "", suggested: false },
    };
    expect(checkCompletion(draft, ["venue"]).problems).toEqual({
      venue: "Enter what this cost",
      music: "Enter an amount like 4,800",
      charged: "Enter what the client paid",
    });
  });
});

describe("ledger words", () => {
  it("names what a total leaves out", () => {
    expect(leftOut([])).toBe("");
    expect(leftOut(["music"])).toBe("Without music");
    expect(leftOut(["venue", "decor", "other"])).toBe("Without venue, decor and other costs");
  });

  it("is only as firm as the softest line", () => {
    const typed = lineWith({ basis: "override" });
    expect(priceCertainty({ lines: [typed, lineWith({ basis: "selected_quote" })] })).toBe("ink");
    expect(priceCertainty({ lines: [typed, lineWith({})] })).toBe("pencil");
    expect(priceCertainty({ lines: [typed, lineWith({ basis: "missing", amount: null })] })).toBe("pencil");
  });
});
