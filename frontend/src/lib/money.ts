/**
 * Money stays text from the API to the screen. It is never turned into a number, because
 * floating point can change digits, and never calculated: totals come from the backend.
 */

const PLAIN_AMOUNT = /^(-?)(\d+)(?:\.(\d+))?$/;

// 4800, 4,800 and 1,45,000. A leading zero before a comma is refused below.
const UNGROUPED = /^\d*$/;
const GROUPED_BY_THREES = /^[1-9]\d{0,2}(,\d{3})+$/;
const GROUPED_INDIAN = /^[1-9]\d?(,\d{2})*,\d{3}$/;

/**
 * "4800.00" becomes "4,800". Decimals show only when they are not zero.
 * The currency decides the grouping and adds its symbol, unless `symbol` is false.
 * Inside the app use useMoney(), which knows the workspace's currency.
 */
export function formatMoney(value: string, currency?: string, { symbol = true } = {}): string {
  const parts = PLAIN_AMOUNT.exec(value);
  if (!parts) return value;
  const [, minus = "", whole = "", fraction = ""] = parts;

  const hasDecimals = /[1-9]/.test(fraction);
  const isZero = !hasDecimals && /^0+$/.test(whole);
  const decimals = hasDecimals ? `.${fraction.padEnd(2, "0")}` : "";
  const sign = isZero ? "" : minus;
  return sign + (symbol ? symbolFor(currency) : "") + groupDigits(whole, currency) + decimals;
}

function groupDigits(whole: string, currency?: string): string {
  // Rupees are written 1,45,000: three digits at the end, then pairs.
  const groups = currency === "INR" ? /\B(?=(\d{2})*\d{3}$)/g : /\B(?=(\d{3})+$)/g;
  return whole.replace(groups, ",");
}

function symbolFor(currency?: string): string {
  if (!currency) return "";
  const parts = new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
  }).formatToParts(0);
  const symbol = parts.find((part) => part.type === "currency")?.value ?? currency;
  // Lettered symbols such as CHF would run into the number. The space must not wrap.
  return /[A-Za-z]$/.test(symbol) ? `${symbol}\u00a0` : symbol;
}

/**
 * Reads what a planner typed and returns it the way the API writes amounts: "4,800" becomes
 * "4800.00". Returns null for blank text and for anything with more than one possible meaning,
 * such as "4.800", so the caller can ask instead of guessing.
 */
export function parseMoneyInput(text: string): string | null {
  const parts = /^([\d,]*)(?:\.(\d{0,2}))?$/.exec(text.trim());
  if (!parts) return null;
  const [, whole = "", fraction = ""] = parts;

  if (!whole && !fraction) return null;
  const readable = [UNGROUPED, GROUPED_BY_THREES, GROUPED_INDIAN].some((form) => form.test(whole));
  if (!readable) return null;

  const digits = whole.replaceAll(",", "").replace(/^0+(?=\d)/, "") || "0";
  return `${digits}.${fraction.padEnd(2, "0")}`;
}
