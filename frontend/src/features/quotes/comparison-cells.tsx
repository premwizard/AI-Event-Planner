import type { ReactNode } from "react";
import { formatDay } from "@/lib/dates";
import { useMoney } from "@/lib/use-money";
import type { ComparedQuote } from "./quote-api";
import { useQuoteMoney } from "./use-quote-money";

/** Fewer days than this are worth pointing at. */
const SOON_DAYS = 7;
const HIGH_DEPOSIT_PERCENT = 50;

export const None = () => <span className="text-pencil">Not stated</span>;
const Look = ({ children }: { children: ReactNode }) => <span className="mark mx-0!">{children}</span>;

export function Amount({ quote, value }: { quote: ComparedQuote; value: string }) {
  const { formatFor } = useQuoteMoney();
  return <b>{formatFor(quote, value)}</b>;
}

export function Against({ difference }: { difference: string | null }) {
  const { format } = useMoney();
  if (difference === null) return <span className="text-pencil">Nothing to compare</span>;
  if (/^-?0\.00$/.test(difference)) return "The same";
  const less = difference.startsWith("-");
  return <b>{format(difference.replace("-", ""))} {less ? "less" : "more"}</b>;
}

export function Tax({ quote }: { quote: ComparedQuote }) {
  if (quote.tax_amount !== null) return <Amount quote={quote} value={quote.tax_amount} />;
  if (quote.tax_included === "yes") return "Included";
  return <Look>{quote.tax_included === "no" ? "Extra, amount not stated" : "Not stated"}</Look>;
}

export function Deposit({ quote }: { quote: ComparedQuote }) {
  if (quote.deposit === null) return <None />;
  const share = quote.deposit_percent;
  return (
    <>
      <Amount quote={quote} value={quote.deposit} />
      {share !== null && (
        <small className="block text-pencil">
          {share >= HIGH_DEPOSIT_PERCENT ? <Look>{share}%</Look> : `${share}%`}
        </small>
      )}
    </>
  );
}

export function Ends({ quote }: { quote: ComparedQuote }) {
  if (!quote.expires_on || quote.days_left === null) return <None />;
  const days = quote.days_left;
  const soon =
    days < 0 ? "Ended" : days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`;
  return (
    <>
      <b>{formatDay(quote.expires_on)}</b>
      {days <= SOON_DAYS && <small className="block"><Look>{soon}</Look></small>}
    </>
  );
}
