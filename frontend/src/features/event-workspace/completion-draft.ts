/**
 * The real costs as they are typed. A suggestion from the price fills a field, but it does not
 * count until the planner confirms it: a guess saved as a cost would mislead future prices.
 */

import type { Schemas } from "@/lib/api";
import { CATEGORIES, type Category } from "@/lib/event-names";
import { parseMoneyInput } from "@/lib/money";

/** One field: a category, or the amount the client was charged. */
export type CostKey = Category | "charged";

export interface CostDraft {
  text: string;
  /** True while the field holds a suggestion nobody has confirmed. */
  suggested: boolean;
}

export type CompletionDraft = Partial<Record<CostKey, CostDraft>>;
export type CompletionProblems = Partial<Record<CostKey, string>>;

interface PriceAmounts {
  lines: { category: Category; amount: string | null }[];
  total: string | null;
}

const BLANK: CostDraft = { text: "", suggested: false };

function suggest(amount: string | null | undefined, format: (amount: string) => string): CostDraft {
  return amount ? { text: format(amount), suggested: true } : BLANK;
}

/** The costs only. `price` is undefined when it could not be loaded. The planner can still type every number. */
export function startDraft(
  needed: Category[],
  price: PriceAmounts | undefined,
  format: (amount: string) => string,
): CompletionDraft {
  const draft: CompletionDraft = {};
  for (const category of CATEGORIES.filter((item) => needed.includes(item))) {
    draft[category] = suggest(price?.lines.find((line) => line.category === category)?.amount, format);
  }
  return draft;
}

/**
 * The client agreed to the latest quote, and the live price can have changed since. `quote` is null
 * when there is none, and undefined when it did not load: then no amount is safe to suggest.
 */
export function suggestCharge(
  quote: { total: string } | null | undefined,
  price: PriceAmounts | undefined,
  format: (amount: string) => string,
): CostDraft {
  if (quote === undefined) return BLANK;
  return suggest(quote ? quote.total : price?.total, format);
}

/** Tidying "7560" into "7,560" when leaving a field is not a decision, so it confirms nothing. */
export function typeCost(before: CostDraft = BLANK, text: string): CostDraft {
  const same = parseMoneyInput(before.text) === parseMoneyInput(text);
  return { text, suggested: before.suggested && same };
}

interface Checked {
  body?: Schemas["EventCompletion"];
  problems: CompletionProblems;
}

/** Categories that were not planned are optional, so a blank one is simply left out. */
export function checkCompletion(draft: CompletionDraft, needed: Category[]): Checked {
  const problems: CompletionProblems = {};
  const costs: Record<string, string> = {};

  function read(key: CostKey, whenBlank: string): string | null {
    const { text, suggested } = draft[key] ?? BLANK;
    const amount = parseMoneyInput(text);
    if (suggested) problems[key] = "Confirm this, or type the real amount";
    else if (amount === null) problems[key] = text.trim() ? "Enter an amount like 4,800" : whenBlank;
    return amount;
  }

  for (const category of CATEGORIES) {
    if (!needed.includes(category) && !draft[category]?.text.trim()) continue;
    costs[category] = read(category, "Enter what this cost") ?? "";
  }
  const charged = read("charged", "Enter what the client paid");

  if (charged === null || Object.keys(problems).length > 0) return { problems };
  return { body: { charged_amount: charged, costs }, problems };
}
