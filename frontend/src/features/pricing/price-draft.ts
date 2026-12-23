import { CATEGORIES, type Category } from "@/lib/event-names";
import { parseMoneyInput } from "@/lib/money";
import type { ChargeKind, PriceOut, PriceUpdate } from "./pricing-queries";

/** What the planner decides, as text exactly as typed. Everything else comes from the API. */
export interface Choices {
  kind: ChargeKind;
  charge: string;
  /** Only the planner's own numbers. A blank one is a gap; one left out follows the suggestion. */
  amounts: Partial<Record<Category, string>>;
}

export interface Draft {
  /** The key of the saved price these choices started from. */
  base: string;
  choices: Choices;
}

const LIMITS: Record<ChargeKind, string> = {
  markup: "1000.00",
  percent_fee: "100.00",
  flat_fee: "9999999999.99",
};
const AMOUNT_LIMIT = "9999999999.99";

/** Both are in the API's form. Padded text compares like numbers without becoming one. */
function isAbove(amount: string, limit: string): boolean {
  const width = Math.max(amount.length, limit.length);
  return amount.padStart(width, "0") > limit.padStart(width, "0");
}

function readUpTo(text: string, limit: string): string | null {
  const amount = parseMoneyInput(text);
  return amount === null || isAbove(amount, limit) ? null : amount;
}

export const readAmount = (text: string) => readUpTo(text, AMOUNT_LIMIT);
export const readCharge = ({ kind, charge }: Choices) => readUpTo(charge, LIMITS[kind]);

/** Only for amounts that can be read but not used. The field itself explains unreadable text. */
export function amountProblem(text: string): string | undefined {
  const amount = parseMoneyInput(text);
  return amount !== null && isAbove(amount, AMOUNT_LIMIT) ? "Enter a smaller amount" : undefined;
}

export function chargeProblem({ kind, charge }: Choices): string | undefined {
  const amount = parseMoneyInput(charge);
  if (amount === null || !isAbove(amount, LIMITS[kind])) return undefined;
  if (kind === "flat_fee") return "Enter a smaller amount";
  return kind === "markup" ? "At most 1,000%" : "At most 100%";
}

export function savedChoices(price: PriceOut, format: (value: string) => string): Choices {
  const typed = price.lines.filter((line) => line.basis === "override" && line.amount !== null);
  return {
    kind: price.charge_kind,
    charge: format(price.charge_value),
    amounts: Object.fromEntries(typed.map((line) => [line.category, format(line.amount ?? "")])),
  };
}

/** The same for two sets of choices that mean the same price, however they were typed. */
export function choicesKey(choices: Choices): string {
  const amounts = CATEGORIES.flatMap((category) => {
    const text = choices.amounts[category];
    return text === undefined ? [] : [[category, readAmount(text) ?? "gap"]];
  });
  return JSON.stringify([choices.kind, readCharge(choices) ?? "gap", amounts]);
}

const unchanged = (value: string) => value;
export const savedKey = (price: PriceOut) => choicesKey(savedChoices(price, unchanged));

/**
 * The request for these choices. A gap is sent as zero, which leaves it out of the totals even
 * when past events could fill it. The screen then names the gap and never offers to save it.
 */
export function toUpdate(choices: Choices): PriceUpdate {
  const typed = Object.entries(choices.amounts);
  return {
    charge_kind: choices.kind,
    charge_value: readCharge(choices) ?? "0.00",
    overrides: Object.fromEntries(typed.map(([name, text]) => [name, readAmount(text) ?? "0.00"])),
  };
}

/** The saved price with one more typed amount, for putting back what was just removed. */
export function withAmount(price: PriceOut, category: Category, amount: string): PriceUpdate {
  const choices = savedChoices(price, unchanged);
  return toUpdate({ ...choices, amounts: { ...choices.amounts, [category]: amount } });
}

/** Categories that still need an amount, in the order of the lines. */
export function findGaps(price: PriceOut, choices: Choices): Category[] {
  return price.lines
    .map((line) => line.category)
    .filter((category) => {
      const text = choices.amounts[category];
      return text === undefined ? price.missing.includes(category) : readAmount(text) === null;
    });
}

export interface ResolvedDraft {
  choices: Choices;
  /** The choices differ from the saved price. */
  dirty: boolean;
  /** The saved price was changed elsewhere since the planner started typing. */
  conflict: boolean;
}

/** Decides what to show from the kept draft and the price as it is saved now. */
export function resolveDraft(
  draft: Draft | null,
  saved: PriceOut,
  format: (value: string) => string,
): ResolvedDraft {
  const asSaved = { choices: savedChoices(saved, format), dirty: false, conflict: false };
  if (!draft) return asSaved;

  // A number for a category that has left the event would put it back into the price.
  const choices = { ...draft.choices, amounts: { ...draft.choices.amounts } };
  for (const category of CATEGORIES) {
    if (!saved.lines.some((line) => line.category === category)) delete choices.amounts[category];
  }

  const now = savedKey(saved);
  const mine = choicesKey(choices);
  if (mine === now) return { choices, dirty: false, conflict: false };
  if (draft.base === now) return { choices, dirty: true, conflict: false };
  // Nothing was really changed here, so there is nothing to choose between.
  if (mine === draft.base) return asSaved;
  return { choices, dirty: true, conflict: true };
}
