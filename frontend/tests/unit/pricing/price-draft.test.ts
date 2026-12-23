import { describe, expect, it } from "vitest";
import {
  amountProblem,
  chargeProblem,
  choicesKey,
  findGaps,
  resolveDraft,
  savedChoices,
  savedKey,
  toUpdate,
  type Choices,
  type Draft,
} from "@/features/pricing/price-draft";
import { formatMoney } from "@/lib/money";
import { catering, music, price, venue } from "./price-fakes";

const saved = price({ lines: [venue, catering, music] });
const own = (amounts: Choices["amounts"], more: Partial<Choices> = {}): Choices => ({
  kind: "markup",
  charge: "20",
  amounts,
  ...more,
});
const draft = (choices: Choices, base = savedKey(saved)): Draft => ({ base, choices });

describe("choices", () => {
  it("take only the planner's own numbers from a saved price", () => {
    expect(savedChoices(saved, formatMoney)).toEqual(own({ venue: "4,800" }));
  });

  it("have one key however the same number is typed", () => {
    expect(choicesKey(own({ venue: "4800.0" }))).toBe(savedKey(saved));
    expect(choicesKey(own({ venue: "4,801" }))).not.toBe(savedKey(saved));
    expect(choicesKey(own({ venue: "" }))).not.toBe(choicesKey(own({ venue: "0" })));
    expect(choicesKey(own({ music: "1", venue: "2" }))).toBe(
      choicesKey(own({ venue: "2", music: "1" })),
    );
  });

  it("become a request that leaves gaps out of the totals", () => {
    expect(toUpdate(own({ venue: "4,800", catering: "7.500" }, { charge: "" }))).toEqual({
      charge_kind: "markup",
      charge_value: "0.00",
      overrides: { venue: "4800.00", catering: "0.00" },
    });
  });
});

describe("findGaps", () => {
  it("counts missing, blank and unreadable amounts, but not one just typed", () => {
    expect(findGaps(saved, own({}))).toEqual(["music"]);
    expect(findGaps(saved, own({ music: "1,200" }))).toEqual([]);
    const gaps = findGaps(saved, own({ venue: "", catering: "4.800" }));
    expect(gaps).toEqual(["venue", "catering", "music"]);
  });
});

describe("limits", () => {
  it("refuses amounts the API cannot hold", () => {
    expect(amountProblem("9,999,999,999.99")).toBeUndefined();
    expect(amountProblem("10,000,000,000")).toBe("Enter a smaller amount");
    expect(findGaps(saved, own({ music: "10000000000" }))).toEqual(["music"]);
  });

  it("knows the limit of each kind of charge", () => {
    const problem = (kind: Choices["kind"], charge: string) => chargeProblem(own({}, { kind, charge }));
    expect(problem("percent_fee", "100")).toBeUndefined();
    expect(problem("percent_fee", "100.01")).toBe("At most 100%");
    expect(problem("markup", "1000.5")).toBe("At most 1,000%");
    expect(problem("flat_fee", "2,500")).toBeUndefined();
  });
});

describe("resolveDraft", () => {
  const resolve = (kept: Draft | null, now = saved) => resolveDraft(kept, now, formatMoney);
  const changedElsewhere = price({ lines: [venue, catering, music], charge_value: "25.00" });

  it("restores unsaved numbers", () => {
    const mine = own({ venue: "5,000" });
    expect(resolve(draft(mine))).toEqual({ choices: mine, dirty: true, conflict: false });
  });

  it("keeps half-typed text that still means the saved price", () => {
    const mine = own({ venue: "4,800." });
    expect(resolve(draft(mine))).toEqual({ choices: mine, dirty: false, conflict: false });
  });

  it("asks when the saved price changed in the meantime", () => {
    const mine = own({ venue: "5,000" });
    const result = resolve(draft(mine), changedElsewhere);
    expect(result).toEqual({ choices: mine, dirty: true, conflict: true });
  });

  it("does not ask when nothing was changed here, or both made the same change", () => {
    const untouched = resolve(draft(own({ venue: "4,800" })), changedElsewhere);
    expect(untouched).toMatchObject({ dirty: false, conflict: false, choices: { charge: "25" } });
    const same = resolve(draft(own({ venue: "4,800" }, { charge: "25" })), changedElsewhere);
    expect(same).toMatchObject({ dirty: false, conflict: false });
  });

  it("drops a number whose category has left the event", () => {
    const without = price({ lines: [venue, catering] });
    const kept = draft(own({ venue: "4,800", music: "900" }), savedKey(without));
    expect(resolve(kept, without)).toMatchObject({ dirty: false });
    expect(resolve(kept, without).choices.amounts).toEqual({ venue: "4,800" });
  });
});
