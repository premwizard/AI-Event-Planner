import { beforeEach, describe, expect, it } from "vitest";
import { keepDraft, loadDraft } from "@/features/pricing/draft-storage";
import { evidenceScale } from "@/features/pricing/evidence-position";
import type { Draft } from "@/features/pricing/price-draft";
import { countOf, formatRate, listCategories } from "@/features/pricing/wording";
import { draftKey } from "@/lib/session";

describe("draft storage", () => {
  beforeEach(() => sessionStorage.clear());
  const draft: Draft = {
    base: "x",
    choices: { kind: "markup", charge: "20", amounts: { venue: "5" } },
  };

  it("keeps a draft per person and per event", () => {
    keepDraft("ana", "e1", draft);
    expect(loadDraft("ana", "e1")).toEqual(draft);
    expect(loadDraft("ben", "e1")).toBeNull();
    expect(loadDraft("ana", "e2")).toBeNull();
    keepDraft("ana", "e1", null);
    expect(loadDraft("ana", "e1")).toBeNull();
  });

  it("ignores anything that is not a draft", () => {
    for (const text of ["{", "3", '{"base":"x"}', '{"base":"x","choices":{"kind":"gift"}}']) {
      sessionStorage.setItem(draftKey("ana", "price:e1"), text);
      expect(loadDraft("ana", "e1")).toBeNull();
    }
  });
});

describe("evidenceScale", () => {
  it("orders by amount, not by text, and keeps the text", () => {
    const scale = evidenceScale(["10000.00", "9000.00", "9500.00"]);
    expect(scale).toMatchObject({ low: "9000.00", high: "10000.00" });
    expect(scale?.position("9500.00")).toBeCloseTo(50);
    expect(scale?.position("20000.00")).toBeGreaterThan(100);
    expect(scale?.position("100.00")).toBeLessThan(0);
  });

  it.each(["4800.00 4800.00", "4800.00", "0.00"])("centres amounts that are all %s", (amounts) => {
    const list = amounts.split(" ");
    expect(evidenceScale(list)?.position(list[0] ?? "")).toBeCloseTo(50);
  });

  it("is empty without evidence", () => expect(evidenceScale([])).toBeNull());
});

describe("wording", () => {
  it("lists categories in a sentence", () => {
    expect(listCategories(["music"])).toBe("music");
    expect(listCategories(["venue", "decor", "music"])).toBe("venue, decor and music");
  });

  it("shows rates without empty decimals", () => {
    const rates = ["5.00", "7.50", "100.00", "0.25", "10"];
    expect(rates.map(formatRate)).toEqual(["5", "7.5", "100", "0.25", "10"]);
  });

  it("counts", () => {
    expect([countOf(1, "guest"), countOf("1,200", "guest")]).toEqual(["1 guest", "1,200 guests"]);
  });
});
