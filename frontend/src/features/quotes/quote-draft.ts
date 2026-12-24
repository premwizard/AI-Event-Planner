import { formatMoney, parseMoneyInput } from "@/lib/money";
import { newId } from "./new-id";
import type { QuoteBody, VendorQuote } from "./quote-api";
import { purposeOf, readPurpose } from "./services";

export type TaxIncluded = VendorQuote["tax_included"];

export interface LineDraft {
  /** Tells rows apart, also in a draft that comes back. A split line has the same `id` as the one it came from. */
  key: string;
  id: string | null;
  description: string;
  purpose: string;
  amount: string;
}

/** The form as typed. Amounts stay text until they are sent. */
export interface QuoteDraft {
  vendor_name: string;
  lines: LineDraft[];
  total: string;
  tax_included: TaxIncluded;
  tax_amount: string;
  /** A code, or "" while the quote does not say clearly which one. */
  currency: string;
  deposit: string;
  expires_on: string;
  terms: string;
  notes: string;
}

export const newLine = (from: Partial<LineDraft> = {}): LineDraft => ({
  id: null,
  description: "",
  purpose: "",
  amount: "",
  ...from,
  // Not a counter: a draft can come back after a reload, beside lines that are new.
  key: newId(),
});

/** Ties a line to its words in the document. Both halves of a split line have the same id. */
export const sourceKey = (lineId: string) => `line:${lineId}`;

/**
 * The quote says something like "$", which is many currencies. The API then names the workspace's
 * own, with a problem, until the planner has picked one.
 */
export function hasUnclearCurrency(quote: VendorQuote, own: string): boolean {
  const asked = quote.problems.some(({ code, field }) => code === "other_currency" && field === "currency");
  return asked && (!quote.currency || quote.currency === own);
}

export function draftOf(quote: VendorQuote | null, currency: string): QuoteDraft {
  const money = (value: string | null) =>
    value === null ? "" : formatMoney(value, currency, { symbol: false });
  return {
    vendor_name: quote?.vendor_name ?? "",
    lines: quote?.items.length
      ? quote.items.map((item) => ({
          // The same each time, so that loading a quote again keeps the focus in its row.
          key: item.id,
          id: item.id,
          description: item.description,
          purpose: item.category && item.service ? purposeOf(item.category, item.service) : "",
          amount: money(item.amount),
        }))
      : [newLine()],
    total: money(quote?.total ?? null),
    // The API adds such a tax to the lines, so the form has to show it.
    tax_included: quote?.tax_included === "unknown" && quote.tax_amount ? "no" : (quote?.tax_included ?? "unknown"),
    tax_amount: money(quote?.tax_amount ?? null),
    currency: quote && hasUnclearCurrency(quote, currency) ? "" : quote?.currency || currency,
    deposit: money(quote?.deposit ?? null),
    expires_on: quote?.expires_on ?? "",
    terms: quote?.terms ?? "",
    notes: quote?.notes ?? "",
  };
}

/** Everything a planner can see and change, in a form that can be compared. */
function valuesOf({ lines, ...rest }: QuoteDraft): string {
  return JSON.stringify([
    ...Object.entries(rest).sort(([one], [other]) => (one < other ? -1 : 1)),
    valuesOfLines(lines),
  ]);
}

function valuesOfLines(lines: LineDraft[]) {
  const typed = lines.filter((line) => line.description || line.purpose || line.amount);
  return typed.map((line) => [line.description, line.purpose, line.amount]);
}

const sameLines = (one: QuoteDraft, other: QuoteDraft) =>
  JSON.stringify(valuesOfLines(one.lines)) === JSON.stringify(valuesOfLines(other.lines));

/** An empty row that was added is no change yet. */
export const sameValues = (one: QuoteDraft, other: QuoteDraft) => valuesOf(one) === valuesOf(other);

/** Both the planner and someone else changed the lines since `first`, and not to the same. */
export const linesClash = (first: QuoteDraft, mine: QuoteDraft, newest: QuoteDraft) =>
  !sameLines(first, mine) && !sameLines(first, newest) && !sameLines(mine, newest);

/**
 * The newest saved values, with only what the planner changed since `first` on top. The lines count
 * as one value: a mix of two people's lines could name a cost twice, or not make either total.
 */
export function mergeDrafts(first: QuoteDraft, mine: QuoteDraft, newest: QuoteDraft): QuoteDraft {
  const names = Object.keys(mine) as (keyof QuoteDraft)[];
  const changed = names.filter((name) =>
    name === "lines" ? !sameLines(first, mine) : first[name] !== mine[name],
  );
  return { ...newest, ...Object.fromEntries(changed.map((name) => [name, mine[name]])) };
}

/** Writes every readable amount the way the fields do when they are left. */
export function tidied(draft: QuoteDraft, currency: string): QuoteDraft {
  const tidy = (text: string, parse = parseMoneyInput) => {
    const amount = parse(text);
    return amount === null ? text : formatMoney(amount, currency, { symbol: false });
  };
  return {
    ...draft,
    lines: draft.lines.map((line) => ({ ...line, amount: tidy(line.amount, parseLineAmount) })),
    total: tidy(draft.total),
    tax_amount: tidy(draft.tax_amount),
    deposit: tidy(draft.deposit),
  };
}

/** The tax amount as typed, unless the planner said that the quote has none. Then it is hidden. */
export const taxOf = (draft: QuoteDraft) => (draft.tax_included === "unknown" ? "" : draft.tax_amount);

/** A discount is written with a minus. Otherwise the same rules as for any amount. */
export function parseLineAmount(text: string): string | null {
  const [, minus = "", rest = ""] = /^\s*([-−]?)(.*)$/.exec(text) ?? [];
  const amount = parseMoneyInput(rest);
  return amount === null ? null : (minus ? "-" : "") + amount;
}

/** Whole cents. Text and big integers, so that no digit is lost on the way. */
function cents(amount: string): bigint {
  return BigInt(amount.replace(".", ""));
}

function fromCents(value: bigint): string {
  const digits = String(value < 0n ? -value : value).padStart(3, "0");
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** Rows that count. An empty one is only a place to type in, unless it is the only one. */
function usedLines(draft: QuoteDraft) {
  const all = draft.lines.map((line, index) => ({ line, index }));
  const used = all.filter(({ line }) => isSent(line));
  return used.length > 0 ? used : all;
}

export type Sum =
  | { state: "gap"; count: number }
  | { state: "no-total" }
  | { state: "equal"; amount: string }
  | { state: "over" | "under"; amount: string };

/** Tells while typing whether the lines make the total. The API decides when it is saved. */
export function checkSum(draft: QuoteDraft): Sum {
  const amounts = usedLines(draft).map(({ line }) => parseLineAmount(line.amount));
  const known = amounts.filter((amount) => amount !== null);
  if (known.length < amounts.length) {
    return { state: "gap", count: amounts.length - known.length };
  }
  const total = parseMoneyInput(draft.total);
  if (total === null) return { state: "no-total" };
  const tax = draft.tax_included === "yes" ? null : parseMoneyInput(taxOf(draft));
  const sum = [...known, tax ?? "0.00"].reduce((all, amount) => all + cents(amount), 0n);
  const gap = sum - cents(total);
  if (gap === 0n) return { state: "equal", amount: fromCents(sum) };
  return { state: gap > 0n ? "over" : "under", amount: fromCents(gap) };
}

/** The first thing to fix before confirming, by the name of its field. Null when none is left. */
export function firstGap(draft: QuoteDraft): { field: string; message: string } | null {
  if (!draft.vendor_name.trim()) return { field: "vendor_name", message: "Enter the vendor's name" };
  for (const { line, index } of usedLines(draft)) {
    const field = `items.${index}`;
    if (!line.description.trim()) return { field, message: "Say what this line is" };
    if (!line.purpose) return { field: `${field}.purpose`, message: "Choose what this pays for" };
    if (parseLineAmount(line.amount) === null) {
      return { field: `${field}.amount`, message: "Enter an amount" };
    }
  }
  return unreadable(draft) ?? sumGap(draft);
}

function sumGap(draft: QuoteDraft) {
  const { state } = checkSum(draft);
  if (state === "equal") return null;
  const message = state === "no-total" ? "Enter the quote total" : "The lines must make this total";
  return { field: "total", message };
}

// The API keeps twelve digits, two of them behind the point.
const TOO_LARGE = /^-?\d{11,}\./;

function amountProblem(text: string, parse: (text: string) => string | null): string | null {
  if (!text.trim()) return null;
  const amount = parse(text);
  if (amount === null) return "Enter an amount like 4,800";
  return TOO_LARGE.test(amount) ? "This amount is too large" : null;
}

/** An amount that cannot be read must not be sent as "not stated". */
export function unreadable(draft: QuoteDraft): { field: string; message: string } | null {
  const amounts = [
    ...draft.lines.map(({ amount }, index) => ({
      field: `items.${index}.amount`, text: amount, parse: parseLineAmount,
    })),
    { field: "tax_amount", text: taxOf(draft), parse: parseMoneyInput },
    { field: "total", text: draft.total, parse: parseMoneyInput },
    { field: "deposit", text: draft.deposit, parse: parseMoneyInput },
  ];
  for (const { field, text, parse } of amounts) {
    const message = amountProblem(text, parse);
    if (message) return { field, message };
  }
  return null;
}

/** An empty row is only a place to type in. */
const isSent = (line: LineDraft) => Boolean(line.description.trim() || line.amount.trim());

/**
 * Which of our fields the API means. It counts only the lines it got, names them "items.0" in its
 * own checks, and "body.items.0.amount" when a value is malformed.
 */
export function fieldOfDetail(draft: QuoteDraft, name: string): string {
  const [first = "", index, part] = name.replace(/^body\./, "").split(".");
  if (first !== "items" || index === undefined) return first;
  const sent = draft.lines.flatMap((line, at) => (isSent(line) ? [at] : []));
  const field = `items.${sent[Number(index)] ?? index}`;
  if (part === "amount") return `${field}.amount`;
  return part === "category" || part === "service" ? `${field}.purpose` : field;
}

export function bodyOf(draft: QuoteDraft, confirm: boolean): QuoteBody {
  const used = draft.lines.filter(isSent);
  return {
    vendor_name: draft.vendor_name.trim(),
    items: used.map((line) => ({
      id: line.id,
      ...readPurpose(line.purpose),
      description: line.description.trim() || "Item",
      amount: parseLineAmount(line.amount),
    })),
    total: parseMoneyInput(draft.total),
    tax_included: draft.tax_included,
    tax_amount: parseMoneyInput(taxOf(draft)),
    deposit: parseMoneyInput(draft.deposit),
    expires_on: draft.expires_on || null,
    terms: draft.terms,
    notes: draft.notes,
    confirm,
  };
}
