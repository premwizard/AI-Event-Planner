import type { ReactNode } from "react";
import { Figure } from "@/components/figure";
import { TextLink } from "@/components/text-link";
import type { Price } from "@/features/event-workspace/event-api";
import { lineCertainty, priceCertainty } from "@/features/event-workspace/ledger-words";
import { pricePath } from "@/features/events/event-queries";
import { CATEGORY_NAMES } from "@/lib/event-names";
import { useMoney } from "@/lib/use-money";
import type { Comparison } from "./quote-api";
import { SERVICE_NAMES } from "./services";

interface ChosenBarProps {
  eventId: string;
  comparison: Comparison;
  price: Price;
  busy: boolean;
}

/** What the choice does to the price. Every figure is the API's own. */
export function ChosenBar({ eventId, comparison, price, busy }: ChosenBarProps) {
  const { format } = useMoney();
  const { category, paid_twice: twice } = comparison;
  const line = price.lines.find((one) => one.category === category);
  const chosen = comparison.quotes.some((quote) => quote.selected);
  const cost = price.complete ? price.cost : price.known_cost;
  const total = price.complete ? price.total : price.known_total;
  const certainty = priceCertainty(price);
  // A typed number wins over a chosen quote, which would otherwise look like a mistake.
  const typed = chosen && line?.basis === "override" && line.amount !== null;
  const before = line?.basis === "selected_quote" ? line.past_amount : null;

  return (
    <div
      aria-busy={busy}
      className="sticky bottom-0 z-4 -mx-gutter mt-8 flex flex-wrap items-center gap-x-10 gap-y-3 border-t-2 border-ink bg-page px-gutter py-3"
    >
      {/* Faint while a choice is being saved, because the sums are still those before it. */}
      <dl aria-live="polite" className="in-aria-busy:opacity-50 flex gap-x-10 max-narrow:w-full max-narrow:justify-between max-narrow:gap-x-3">
        <Amount name={CATEGORY_NAMES[category]}>
          {before && (
            <s className="mr-2 text-lead font-medium text-pencil max-narrow:hidden">
              <span className="sr-only">was </span>{format(before)}
            </s>
          )}
          {line?.amount ? <Figure value={line.amount} certainty={lineCertainty(line)} /> : "No price yet"}
        </Amount>
        {cost !== null && <Amount name="Cost"><Figure value={cost} certainty={certainty} /></Amount>}
        {total !== null && <Amount name="Client price"><Figure value={total} certainty={certainty} /></Amount>}
      </dl>
      {(twice.length > 0 || typed) && (
        <p role="status">
          <span className="mark mx-0!">
            {typed
              ? "The price uses the number you typed, not the quote"
              : `Paid twice: ${twice.map((service) => SERVICE_NAMES[service].toLowerCase()).join(", ")}`}
          </span>
        </p>
      )}
      <TextLink look="go" href={pricePath(eventId)} className="ml-auto min-h-12! max-narrow:w-full">
        Review the price
      </TextLink>
    </div>
  );
}

function Amount({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-small text-pencil">{name}</dt>
      <dd className="font-narrow text-[1.5rem] leading-[1.15] font-bold max-narrow:text-[1.25rem]">{children}</dd>
    </div>
  );
}
