import { formatMoney, parseMoneyInput } from "@/lib/money";
import type { QuoteBody, VendorQuote } from "./quote-api";
import { purposeOf, readPurpose } from "./services";

export type TaxIncluded = VendorQuote["tax_included"];

export interface LineDraft {
  /** For React only. A split line has the same `id` as the one it came from. */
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
  deposit: string;
  expires_on: string;
  terms: string;
  notes: string;
}

let lastKey = 0;
export const newLine = (from: Partial<LineDraft> = {}): LineDraft => ({
  id: null,
  description: "",
  purpose: "",
  amount: "",
  ...from,
  key: `line-${(lastKey += 1)}`,
});

export function draftOf(quote: VendorQuote | null, currency: string): QuoteDraft {
  const money = (value: string | null) =>
    value === null ? "" : formatMoney(value, currency, { symbol: false });
  return {
    vendor_name: quote?.vendor_name ?? "",
    lines: quote?.items.length
      ? quote.items.map((item) =>
          newLine({
            id: item.id,
            description: item.description,
            purpose: item.category && item.service ? purposeOf(item.category, item.service) : "",
            amount: money(item.amount),
          }),
        )
      : [newLine()],
    total: money(quote?.total ?? null),
    tax_included: quote?.tax_included ?? "unknown",
    tax_amount: money(quote?.tax_amount ?? null),
    deposit: money(quote?.deposit ?? null),
    expires_on: quote?.expires_on ?? "",
    terms: quote?.terms ?? "",
    notes: quote?.notes ?? "",
  };
}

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
  const used = all.filter(({ line }) => line.description.trim() || line.amount.trim());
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
  const tax = draft.tax_included === "yes" ? null : parseMoneyInput(draft.tax_amount);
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
  return sumGap(draft) ?? unreadable(draft);
}

function sumGap(draft: QuoteDraft) {
  const { state } = checkSum(draft);
  if (state === "equal") return null;
  const message = state === "no-total" ? "Enter the quote total" : "The lines must make this total";
  return { field: "total", message };
}

/** An amount that cannot be read must not be sent as "not stated". */
export function unreadable(draft: QuoteDraft): { field: string; message: string } | null {
  for (const field of ["total", "tax_amount", "deposit"] as const) {
    if (draft[field].trim() && parseMoneyInput(draft[field]) === null) {
      return { field, message: "Enter an amount like 4,800" };
    }
  }
  const line = draft.lines.findIndex(
    ({ amount }) => amount.trim() && parseLineAmount(amount) === null,
  );
  return line < 0 ? null : { field: `items.${line}.amount`, message: "Enter an amount like 4,800" };
}

export function bodyOf(draft: QuoteDraft, confirm: boolean): QuoteBody {
  // An empty row is only a place to type in.
  const used = draft.lines.filter((line) => line.description.trim() || line.amount.trim());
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
    tax_amount: parseMoneyInput(draft.tax_amount),
    deposit: parseMoneyInput(draft.deposit),
    expires_on: draft.expires_on || null,
    terms: draft.terms,
    notes: draft.notes,
    confirm,
  };
}
