import { useId } from "react";
import { TextLink } from "@/components/text-link";
import { classNames } from "@/lib/class-names";
import { quotePath, type ComparedQuote } from "./quote-api";
import { useQuoteMoney } from "./use-quote-money";

interface VendorHeadingProps {
  eventId: string;
  quote: ComparedQuote;
  /** The choice is being saved. It can still be changed. */
  busy: boolean;
  readOnly: boolean;
  onSelect: (selected: boolean) => void;
}

/**
 * The size of every vendor's price: as large as the design asks, but never wider than its
 * column. `--letters` is the length of the longest price, so that all have the same size, and
 * 0.47 is a little more than the width of one letter.
 */
const PRICE_SIZE =
  "text-[length:min(var(--t-date),100cqi/(var(--letters)*0.47))] " +
  "max-narrow:text-[length:min(1.5rem,100cqi/(var(--letters)*0.47))]";

/** The whole heading is the label of its box. Names, prices and notes each share a line. */
export function VendorHeading({ eventId, quote, busy, readOnly, onSelect }: VendorHeadingProps) {
  const { own, isForeign, isUnclear, formatFor } = useQuoteMoney();
  const foreign = isForeign(quote);
  const unclear = isUnclear(quote);
  const reason = useId();
  // One that was chosen earlier can still be let go.
  const fixed = readOnly || ((foreign || unclear) && !quote.selected);
  const partly = quote.total !== quote.category_amount && (
    <span className="block text-pencil">of {formatFor(quote, quote.total)} in all</span>
  );
  return (
    <div
      role="columnheader"
      className="row-span-3 grid grid-rows-subgrid border-l border-rule nth-2:border-l-0"
    >
      <label
        className={classNames(
          "grid min-w-0 grid-rows-subgrid border-t-5 px-4 pt-3 max-narrow:px-2",
          unclear ? "row-span-2" : "row-span-3 pb-4",
          !fixed && "cursor-pointer hover:bg-wash",
          quote.selected ? "border-plum bg-wash" : "border-transparent",
        )}
      >
        <span className="flex min-h-8 items-start gap-3 font-narrow text-[1.375rem] leading-[1.1] font-bold max-narrow:flex-col max-narrow:text-lead">
          <input
            type="checkbox"
            checked={quote.selected}
            disabled={fixed}
            aria-busy={busy}
            aria-describedby={unclear ? reason : undefined}
            className="size-[22px] flex-none accent-plum"
            onChange={(event) => onSelect(event.target.checked)}
          />
          <span className="min-w-0 [overflow-wrap:anywhere]">{quote.vendor_name}</span>
        </span>
        <span className="@container mt-2 block text-right font-narrow font-bold">
          <span className={classNames("block leading-[1.1] whitespace-nowrap", PRICE_SIZE)}>
            {formatFor(quote, quote.category_amount)}
          </span>
        </span>
        {!unclear && (
          <span className="block min-h-6 text-right">
            {partly}
            {foreign && !readOnly && (
              <span className="block">
                {quote.selected
                  ? `Not in ${own}, so the price is wrong while it is chosen.`
                  : `Enter its amounts in ${own} to choose it.`}
              </span>
            )}
          </span>
        )}
      </label>
      {unclear && (
        // Outside the label, because a link in it would be a part of the box's name.
        <div className={classNames("px-4 pb-4 text-right max-narrow:px-2", quote.selected && "bg-wash")}>
          {partly}
          <p id={reason}>Its currency is not clear.</p>
          {!readOnly && (
            <TextLink look="plain" href={quotePath(eventId, quote.id)}>
              Choose the currency <span className="sr-only">of {quote.vendor_name}</span>
            </TextLink>
          )}
        </div>
      )}
    </div>
  );
}
