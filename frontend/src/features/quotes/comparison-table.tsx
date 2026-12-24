import type { CSSProperties, ReactNode } from "react";
import { TextLink } from "@/components/text-link";
import { classNames } from "@/lib/class-names";
import { CATEGORY_NAMES } from "@/lib/event-names";
import { useMoney } from "@/lib/use-money";
import { Against, Amount, Deposit, Ends, None, Tax } from "./comparison-cells";
import { quotePath, type ComparedQuote, type Comparison } from "./quote-api";
import { SERVICE_NAMES } from "./services";
import { useQuoteMoney } from "./use-quote-money";
import { VendorHeading } from "./vendor-heading";

interface ComparisonTableProps {
  eventId: string;
  comparison: Comparison;
  /** Choices that are still being saved, by quote. */
  pending: Record<string, boolean>;
  readOnly: boolean;
  onSelect: (id: string, selected: boolean) => void;
}

const LINE =
  "grid grid-cols-[210px_repeat(var(--vendors),minmax(200px,1fr))] max-narrow:grid-cols-[repeat(var(--vendors),minmax(150px,1fr))]";
/**
 * Stays in view while the vendors scroll past, so that every figure keeps its name. Its edge
 * shows that a figure beside it is cut off. It is also the edge of the first vendor.
 */
const NAMES = "sticky left-0 z-1 bg-page narrow:border-r narrow:border-rule";

/** One column per vendor and one row per thing to compare. */
export function ComparisonTable({ eventId, comparison, pending, readOnly, onSelect }: ComparisonTableProps) {
  const { format } = useMoney();
  const { formatFor } = useQuoteMoney();
  const { category } = comparison;
  const quotes = comparison.quotes.map((quote) => ({
    ...quote,
    selected: pending[quote.id] ?? quote.selected,
  }));
  const letters = Math.max(...quotes.map((quote) => formatFor(quote, quote.category_amount).length));
  const row = (label: ReactNode, cell: (quote: ComparedQuote) => ReactNode) => (
    <Row label={label} quotes={quotes} cell={cell} />
  );
  return (
    // Many vendors scroll here, so the page itself never moves sideways. It is `relative` to
    // also hold the words for screen readers, which would otherwise widen the page.
    <div
      className="relative mt-4 overflow-x-auto"
      tabIndex={0}
      role="region"
      aria-label={`${CATEGORY_NAMES[category]} quotes`}
    >
      <div
        role="table"
        aria-label={`${CATEGORY_NAMES[category]} quotes`}
        className="min-w-fit"
        style={{ "--vendors": quotes.length, "--letters": letters } as CSSProperties}
      >
        <div role="row" className={classNames(LINE, "border-b-2 border-ink")}>
          <span role="columnheader" className={classNames(NAMES, "row-span-3 max-narrow:sr-only")}>
            <span className="sr-only">Compared</span>
          </span>
          {quotes.map((quote) => (
            <VendorHeading
              key={quote.id}
              eventId={eventId}
              quote={quote}
              busy={quote.id in pending}
              readOnly={readOnly}
              onSelect={(selected) => onSelect(quote.id, selected)}
            />
          ))}
        </div>
        {row("A guest", (quote) => <Amount quote={quote} value={quote.per_guest} />)}
        {comparison.past_amount !== null &&
          row(
            <>Against past events <small className="block font-medium text-pencil">{format(comparison.past_amount)}</small></>,
            (quote) => <Against difference={quote.past_difference} />,
          )}
        {comparison.services.map((service) => (
          <Row
            key={service}
            label={SERVICE_NAMES[service]}
            quotes={quotes}
            isMissing={(quote) => quote.services[service] === undefined}
            cell={(quote) => {
              const amount = quote.services[service];
              return amount === undefined ? (
                <span className="bg-page px-1 text-pencil">Not included</span>
              ) : (
                <Amount quote={quote} value={amount} />
              );
            }}
          />
        ))}
        {row("Tax", (quote) => <Tax quote={quote} />)}
        {row("Deposit", (quote) => <Deposit quote={quote} />)}
        {row("Offer ends", (quote) => <Ends quote={quote} />)}
        {row("Terms", (quote) =>
          quote.terms ? <p className="text-left whitespace-pre-line">{quote.terms}</p> : <None />,
        )}
        {row(<span className="sr-only">Quote</span>, (quote) => (
          <TextLink look="plain" href={quotePath(eventId, quote.id)}>
            Open <span className="sr-only">the quote of {quote.vendor_name}</span>
          </TextLink>
        ))}
      </div>
    </div>
  );
}

interface RowProps {
  label: ReactNode;
  quotes: ComparedQuote[];
  cell: (quote: ComparedQuote) => ReactNode;
  isMissing?: (quote: ComparedQuote) => boolean;
}

function Row({ label, quotes, cell, isMissing }: RowProps) {
  return (
    <div role="row" className={classNames(LINE, "border-b border-rule")}>
      <div
        role="rowheader"
        className={classNames(
          NAMES,
          "py-[11px] pr-4 font-bold max-narrow:col-span-full max-narrow:justify-self-start max-narrow:pt-2 max-narrow:pb-0 max-narrow:text-small",
        )}
      >
        {label}
      </div>
      {quotes.map((quote) => (
        <div
          key={quote.id}
          role="cell"
          className={classNames(
            "min-w-0 border-l border-rule px-4 py-[11px] text-right [overflow-wrap:anywhere] max-narrow:px-2 max-narrow:py-1.5 nth-2:border-l-0",
            quote.selected && "bg-wash",
            isMissing?.(quote) && "hatched",
          )}
        >
          {cell(quote)}
        </div>
      ))}
    </div>
  );
}
