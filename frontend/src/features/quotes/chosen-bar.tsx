import { useRef, type ReactNode } from "react";
import { Button } from "@/components/button";
import { Figure } from "@/components/figure";
import { TextLink } from "@/components/text-link";
import type { Price } from "@/features/event-workspace/event-api";
import { leftOut, lineCertainty, priceCertainty } from "@/features/event-workspace/ledger-words";
import { pricePath } from "@/features/events/event-queries";
import { classNames } from "@/lib/class-names";
import { CATEGORY_NAMES } from "@/lib/event-names";
import { useMoney } from "@/lib/use-money";
import type { Comparison } from "./quote-api";
import { SERVICE_NAMES } from "./services";

interface ChosenBarProps {
  eventId: string;
  comparison: Comparison;
  /** Undefined when it never loaded. */
  price: Price | undefined;
  /** A choice is being saved. */
  busy: boolean;
  /** The figures could not be loaded again, so they may be those before the last choice. */
  failed: boolean;
  retrying: boolean;
  /** Tells whether it worked. */
  onRetry: () => Promise<boolean>;
}

/** What the choice does to the price. Every figure is the API's own. */
export function ChosenBar(props: ChosenBarProps) {
  const { eventId, comparison, price, busy, failed, retrying, onRetry } = props;
  const bar = useRef<HTMLDivElement>(null);
  const old = busy || failed;
  // The figures already say it when this category has no price.
  const priced = price?.lines.some((line) => line.category === comparison.category && line.amount);
  const without =
    price && leftOut(price.missing.filter((one) => priced || one !== comparison.category));

  async function retry() {
    // The pressed button goes away with its message.
    if (await onRetry()) bar.current?.querySelector("a")?.focus();
  }

  return (
    <div
      ref={bar}
      aria-busy={busy}
      className="sticky bottom-0 z-4 -mx-gutter mt-8 flex flex-wrap items-center gap-x-10 gap-y-3 border-t-2 border-ink bg-page px-gutter py-3"
    >
      {price && <Figures comparison={comparison} price={price} old={old} />}
      <div className="min-w-[15rem] flex-1 empty:hidden max-narrow:w-full max-narrow:flex-none">
        {failed && (
          <div role="alert" className="flex flex-wrap items-center gap-x-4">
            <p>{price ? "The new price did not load." : "The price did not load."}</p>
            <Button look="plain" busy={retrying && "Loading"} onClick={() => void retry()}>Try again</Button>
          </div>
        )}
        {without && <p className={classNames("text-pencil", old && "opacity-50")}>{without}</p>}
        {price && <Warning comparison={comparison} price={price} />}
      </div>
      <TextLink look="go" href={pricePath(eventId)} className="ml-auto min-h-12! max-narrow:w-full">
        Review the price
      </TextLink>
    </div>
  );
}

interface FiguresProps {
  comparison: Comparison;
  price: Price;
  /** Drawn faint, because these are the sums before the last choice. */
  old: boolean;
}

function Figures({ comparison: { category }, price, old }: FiguresProps) {
  const { format } = useMoney();
  const line = price.lines.find((one) => one.category === category);
  const cost = price.complete ? price.cost : price.known_cost;
  const total = price.complete ? price.total : price.known_total;
  const certainty = priceCertainty(price);
  const before = line?.basis === "selected_quote" ? line.past_amount : null;
  return (
    <dl
      aria-live="polite"
      className={classNames(
        "flex flex-wrap gap-x-10 gap-y-1 max-narrow:w-full max-narrow:justify-between max-narrow:gap-x-3",
        old && "opacity-50",
      )}
    >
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
  );
}

/** At most one, the most certain first. */
function Warning({ comparison, price }: { comparison: Comparison; price: Price }) {
  const { category, paid_twice: twice, may_overlap: overlap = [] } = comparison;
  const line = price.lines.find((one) => one.category === category);
  const chosen = comparison.quotes.some((quote) => quote.selected);
  // A typed number wins over a chosen quote, which would otherwise look like a mistake.
  const typed = chosen && line?.basis === "override" && line.amount !== null;
  const certain = typed
    ? "The price uses the number you typed, not the quote"
    : twice.length > 0 &&
      `Paid twice: ${twice.map((service) => SERVICE_NAMES[service].toLowerCase()).join(", ")}`;
  if (certain) return <p role="status"><span className="mark mx-0!">{certain}</span></p>;
  // Without the highlighter, because it is only a possibility.
  return overlap.length > 0 && <p role="status">These quotes may cover the same thing</p>;
}

function Amount({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-small text-pencil">{name}</dt>
      <dd className="font-narrow text-[1.5rem] leading-[1.15] font-bold max-narrow:text-[1.25rem]">{children}</dd>
    </div>
  );
}
