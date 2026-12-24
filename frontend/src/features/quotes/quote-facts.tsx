import type { ReactNode } from "react";
import { formatDay } from "@/lib/dates";
import { useMoney } from "@/lib/use-money";
import { useWorkspace } from "@/lib/workspace";
import type { VendorQuote } from "./quote-api";
import { TAX_CHOICES } from "./quote-fields";
import { PURPOSES, purposeOf } from "./services";

/** A quote of an event that is over. It can be read, and nothing can be changed. */
export function QuoteFacts({ quote }: { quote: VendorQuote }) {
  const { format } = useMoney();
  const { currency } = useWorkspace();
  const money = (amount: string | null) => (amount === null ? null : format(amount));
  const tax = TAX_CHOICES.find((choice) => choice.value === quote.tax_included)?.label;
  const total = money(quote.total);
  const foreign = quote.currency && quote.currency !== currency;
  return (
    <div>
      <ul className="mb-4 border-t-2 border-ink">
        {quote.items.map((item) => (
          <li key={item.id} className="flex items-baseline gap-x-4 border-b border-rule py-2.5">
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              {item.description}{" "}
              <span className="text-pencil">
                {PURPOSES.find(({ value }) =>
                  item.category && item.service && value === purposeOf(item.category, item.service))?.label}
              </span>
            </span>
            <b>{money(item.amount)}</b>
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-[130px_minmax(0,1fr)] gap-x-3 gap-y-3 max-review:grid-cols-[96px_minmax(0,1fr)]">
        <Fact name="Quote total">{total && (foreign ? `${total} ${quote.currency}` : total)}</Fact>
        <Fact name="Tax">{tax}</Fact>
        <Fact name="Tax amount">{money(quote.tax_amount)}</Fact>
        <Fact name="Deposit">{money(quote.deposit)}</Fact>
        <Fact name="Offer ends">{quote.expires_on && formatDay(quote.expires_on, "full")}</Fact>
        <Fact name="Terms">{quote.terms}</Fact>
        <Fact name="Your notes">{quote.notes}</Fact>
      </dl>
    </div>
  );
}

/** What the quote does not say is left out. */
function Fact({ name, children }: { name: string; children: ReactNode }) {
  if (!children) return null;
  return (
    <>
      <dt className="font-bold">{name}</dt>
      <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">{children}</dd>
    </>
  );
}
