import type { CSSProperties, ReactNode } from "react";
import { TextLink } from "@/components/text-link";
import { classNames } from "@/lib/class-names";
import { formatDay } from "@/lib/dates";
import { CATEGORY_NAMES } from "@/lib/event-names";
import { useMoney } from "@/lib/use-money";
import { quotePath, type ComparedQuote, type Comparison } from "./quote-api";
import { SERVICE_NAMES } from "./services";

/** Fewer days than this are worth pointing at. */
const SOON_DAYS = 7;
const HIGH_DEPOSIT_PERCENT = 50;

interface ComparisonTableProps {
  eventId: string;
  comparison: Comparison;
  /** Choices that are still being saved, by quote. */
  pending: Record<string, boolean>;
  readOnly: boolean;
  onSelect: (id: string, selected: boolean) => void;
}

const LINE =
  "grid grid-cols-[210px_repeat(var(--vendors),minmax(150px,1fr))] max-narrow:grid-cols-[repeat(var(--vendors),minmax(132px,1fr))]";

/** One column per vendor and one row per thing to compare. */
export function ComparisonTable({ eventId, comparison, pending, readOnly, onSelect }: ComparisonTableProps) {
  const { format } = useMoney();
  const { category } = comparison;
  const quotes = comparison.quotes.map((quote) => ({
    ...quote,
    selected: pending[quote.id] ?? quote.selected,
  }));
  const row = (label: ReactNode, cell: (quote: ComparedQuote) => ReactNode) => (
    <Row label={label} quotes={quotes} cell={cell} />
  );
  return (
    // Many vendors scroll here, so the page itself never moves sideways.
    <div className="mt-4 overflow-x-auto" tabIndex={0} role="region" aria-label={`${CATEGORY_NAMES[category]} quotes`}>
      <div
        role="table"
        aria-label={`${CATEGORY_NAMES[category]} quotes`}
        className="min-w-fit"
        style={{ "--vendors": quotes.length } as CSSProperties}
      >
        <div role="row" className={classNames(LINE, "border-b-2 border-ink")}>
          <span role="columnheader" className="max-narrow:sr-only"><span className="sr-only">Compared</span></span>
          {quotes.map((quote) => (
            <Vendor
              key={quote.id}
              quote={quote}
              busy={quote.id in pending}
              readOnly={readOnly}
              onSelect={(selected) => onSelect(quote.id, selected)}
            />
          ))}
        </div>
        {row("A guest", (quote) => <b>{format(quote.per_guest)}</b>)}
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
                <b>{format(amount)}</b>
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

interface VendorProps {
  quote: ComparedQuote;
  busy: boolean;
  readOnly: boolean;
  onSelect: (selected: boolean) => void;
}

/** The whole heading is the label of its box. */
function Vendor({ quote, busy, readOnly, onSelect }: VendorProps) {
  const { format } = useMoney();
  const partly = quote.total !== quote.category_amount;
  return (
    <div role="columnheader" className="border-l border-rule max-narrow:first-of-type:border-l-0">
      <label
        className={classNames(
          "block h-full border-t-5 px-4 pt-3 pb-4 max-narrow:px-2",
          !readOnly && "cursor-pointer hover:bg-wash",
          quote.selected ? "border-plum bg-wash" : "border-transparent",
        )}
      >
        <span className="flex min-h-8 items-center gap-3 font-narrow text-[1.375rem] leading-[1.1] font-bold max-narrow:min-h-[78px] max-narrow:flex-col max-narrow:items-start max-narrow:text-lead">
          <input
            type="checkbox"
            checked={quote.selected}
            disabled={readOnly}
            aria-busy={busy}
            className="size-[22px] flex-none accent-plum"
            onChange={(event) => !busy && onSelect(event.target.checked)}
          />
          <span className="[overflow-wrap:anywhere]">{quote.vendor_name}</span>
        </span>
        <span className="mt-2 block text-right font-narrow text-date leading-[1.1] font-bold max-narrow:text-[1.5rem]">
          {format(quote.category_amount)}
        </span>
        <span className="block min-h-6 text-right">
          {partly && <span className="text-pencil">of {format(quote.total)} in all</span>}
        </span>
      </label>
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
        className="py-[11px] pr-4 font-bold max-narrow:col-span-full max-narrow:pt-2 max-narrow:pb-0 max-narrow:text-small"
      >
        {label}
      </div>
      {quotes.map((quote) => (
        <div
          key={quote.id}
          role="cell"
          className={classNames(
            "min-w-0 border-l border-rule px-4 py-[11px] text-right [overflow-wrap:anywhere] max-narrow:px-2 max-narrow:py-1.5",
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

const None = () => <span className="text-pencil">Not stated</span>;
const Look = ({ children }: { children: ReactNode }) => <span className="mark mx-0!">{children}</span>;

function Against({ difference }: { difference: string | null }) {
  const { format } = useMoney();
  if (difference === null) return <None />;
  if (/^-?0\.00$/.test(difference)) return "The same";
  const less = difference.startsWith("-");
  return <b>{format(difference.replace("-", ""))} {less ? "less" : "more"}</b>;
}

function Tax({ quote }: { quote: ComparedQuote }) {
  const { format } = useMoney();
  if (quote.tax_amount !== null) return <b>{format(quote.tax_amount)}</b>;
  if (quote.tax_included === "yes") return "Included";
  return <Look>{quote.tax_included === "no" ? "Extra, amount not stated" : "Not stated"}</Look>;
}

function Deposit({ quote }: { quote: ComparedQuote }) {
  const { format } = useMoney();
  if (quote.deposit === null) return <None />;
  const share = quote.deposit_percent;
  return (
    <>
      <b>{format(quote.deposit)}</b>
      {share !== null && (
        <small className="block text-pencil">
          {share >= HIGH_DEPOSIT_PERCENT ? <Look>{share}%</Look> : `${share}%`}
        </small>
      )}
    </>
  );
}

function Ends({ quote }: { quote: ComparedQuote }) {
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
