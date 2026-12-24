import { sameLines, taxOf, type QuoteDraft } from "./quote-draft";

interface Part {
  /** As the notice calls it, after "The". */
  words: string;
  plural?: boolean;
  /** An amount, which means nothing without its currency. */
  money?: boolean;
  fields: (keyof QuoteDraft)[];
  same: (one: QuoteDraft, other: QuoteDraft) => boolean;
}

const plain = (field: Exclude<keyof QuoteDraft, "lines">, words: string, more: Partial<Part> = {}): Part => ({
  words, fields: [field], same: (one, other) => one[field] === other[field], ...more,
});

const CURRENCY = plain("currency", "currency");

/**
 * What is kept or replaced as a whole when two people changed a quote. All lines are one part: a mix
 * could name a cost twice. So are the tax and its amount, because one explains the other.
 */
const PARTS: Part[] = [
  plain("vendor_name", "vendor"),
  { words: "lines", plural: true, money: true, fields: ["lines"], same: sameLines },
  {
    words: "tax", money: true, fields: ["tax_included", "tax_amount"],
    same: (one, other) => one.tax_included === other.tax_included && taxOf(one) === taxOf(other),
  },
  plain("total", "total", { money: true }),
  CURRENCY,
  plain("deposit", "deposit", { money: true }),
  plain("expires_on", "end of the offer"),
  plain("terms", "terms", { plural: true }),
  plain("notes", "notes", { plural: true }),
];

const changedParts = (from: QuoteDraft, to: QuoteDraft) => PARTS.filter((part) => !part.same(from, to));

/** The newest saved values, with only what the planner changed since `first` on top. */
export function mergeDrafts(first: QuoteDraft, mine: QuoteDraft, newest: QuoteDraft): QuoteDraft {
  const fields = changedParts(first, mine).flatMap((part) => part.fields);
  return { ...newest, ...Object.fromEntries(fields.map((field) => [field, mine[field]])) };
}

/** What the planner should know before keeping their changes. Empty when nothing gets in the way. */
export function conflictWords(first: QuoteDraft, mine: QuoteDraft, newest: QuoteDraft): string {
  const typed = changedParts(first, mine);
  const theirs = changedParts(first, newest);
  const both = typed.filter((part) => theirs.includes(part) && !part.same(mine, newest));
  return [clashWords(both), currencyWords(typed, theirs, mine, newest)].filter(Boolean).join(" ");
}

function clashWords(both: Part[]): string {
  const names = both.map((part) => part.words);
  const last = names.pop();
  if (!last) return "";
  const list = names.length > 0 ? `${names.join(", ")} and ${last}` : last;
  const many = both.length > 1 || both[0]?.plural;
  return `The ${list} ${many ? "were" : "was"} changed there too. If you keep your changes, yours ${
    many ? "replace them" : "replaces it"
  }.`;
}

/** Nothing is converted, so an amount must not move into another currency unnoticed. */
function currencyWords(typed: Part[], theirs: Part[], mine: QuoteDraft, newest: QuoteDraft): string {
  const hasAmount = (parts: Part[]) => parts.some((part) => part.money);
  if (typed.includes(CURRENCY)) {
    return !theirs.includes(CURRENCY) && hasAmount(theirs) && mine.currency
      ? `Amounts were changed there, and would be in ${mine.currency}, the currency you chose.`
      : "";
  }
  return theirs.includes(CURRENCY) && hasAmount(typed) && newest.currency
    ? `The currency was changed there, so the amounts you typed would be in ${newest.currency}.`
    : "";
}
