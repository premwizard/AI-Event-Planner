"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/button";
import { Figure } from "@/components/figure";
import { LoadingLines } from "@/components/loading-lines";
import { TextLink } from "@/components/text-link";
import { pricePath } from "@/features/events/event-queries";
import { printPath, useLatestQuote } from "@/features/pricing/pricing-queries";
import { quotesPath } from "@/features/quotes/quote-api";
import { messageFor } from "@/lib/api-error";
import { classNames } from "@/lib/class-names";
import { CATEGORIES, CATEGORY_NAMES } from "@/lib/event-names";
import { isRedirecting } from "@/lib/query";
import { useMoney } from "@/lib/use-money";
import { usePriceQuery, type EventRecord, type Price } from "./event-api";
import { EventPapers } from "./event-papers";
import { leftOut, lineCertainty, pastEventCount, priceCertainty } from "./ledger-words";

const ROW = "grid grid-cols-[112px_minmax(0,1fr)_auto] items-baseline gap-x-4 max-narrow:grid-cols-[minmax(0,1fr)_auto]";
const WORDS = "max-narrow:col-start-1 max-narrow:row-start-2";
const AMOUNT = "text-right max-narrow:col-start-2 max-narrow:row-start-1";

/** Vendors and budget are one table: what is needed, where its number comes from, the amount. */
export function PriceLedger({ event, closed }: { event: EventRecord; closed: boolean }) {
  const { data: price, error, refetch, isFetching } = usePriceQuery(event.id);
  return (
    <section aria-labelledby="money">
      <LedgerHead title="Vendors and budget" eventId={event.id} closed={closed} />
      {price ? (
        <PriceLines price={price} eventId={event.id} closed={closed} />
      ) : error && !isRedirecting(error) ? (
        <div role="alert" className="mt-4 border-t-2 border-ink pt-4">
          <p className="mb-3">The price did not load. {messageFor(error)}</p>
          <Button busy={isFetching && "Loading"} onClick={() => refetch()}>Try again</Button>
        </div>
      ) : (
        <div className="mt-4">
          <LoadingLines label="Loading the price" rows={event.needed_categories.length + 1} />
        </div>
      )}
    </section>
  );
}

function LedgerHead({ title, eventId, closed }: { title: string; eventId: string; closed: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
      <h2 id="money">{title}</h2>
      <EventPapers eventId={eventId} closed={closed} />
    </div>
  );
}

function PriceLines({ price, eventId, closed }: { price: Price; eventId: string; closed: boolean }) {
  const certainty = priceCertainty(price);
  // Totals of the lines that have a price. The words beside them say what is left out.
  const cost = price.complete ? price.cost : price.known_cost;
  const total = price.complete ? price.total : price.known_total;
  const without = leftOut(price.missing);

  return (
    <dl className="mt-4 border-t-2 border-ink">
      {price.lines.map((line) => (
        <Line key={line.category} name={CATEGORY_NAMES[line.category]} words={<Source line={line} eventId={eventId} />}>
          {line.amount === null ? (
            <NoPrice />
          ) : (
            <Figure value={line.amount} certainty={lineCertainty(line)} />
          )}
        </Line>
      ))}
      {cost !== null && (
        <div className={classNames(ROW, "pt-3")}>
          <dt className="font-bold">Cost</dt>
          <dd className={classNames(WORDS, "text-pencil")}>{without}</dd>
          <dd className={classNames(AMOUNT, "font-bold [&_*]:font-bold")}>
            <Figure value={cost} certainty={certainty} />
          </dd>
        </div>
      )}
      <div className={classNames(ROW, "items-center! pt-3")}>
        <dt className="font-bold">Client price</dt>
        <dd className="max-narrow:col-span-2 max-narrow:row-start-3 max-narrow:mt-3 max-narrow:empty:hidden">
          {!closed && (
            <TextLink
              href={pricePath(eventId)}
              look={price.complete ? "alt" : "go"}
              className="max-narrow:w-full"
            >
              {price.complete ? "Review the price" : "Finish the price"}
            </TextLink>
          )}
        </dd>
        <dd className={classNames(AMOUNT, total !== null && "font-narrow text-[2.25rem] leading-none")}>
          {total === null ? <NoPrice /> : <Total value={total} pencil={certainty === "pencil"} />}
        </dd>
        <LatestQuote eventId={eventId} />
      </div>
    </dl>
  );
}

/** What the client was told last. The live price above it can have moved on since then. */
function LatestQuote({ eventId }: { eventId: string }) {
  const { data: quote } = useLatestQuote(eventId);
  const { format } = useMoney();
  if (!quote) return null;
  return (
    <dd className="col-span-full row-start-2 text-right">
      <TextLink look="plain" href={printPath(quote.id, eventId)} className="text-pencil">
        Quote {quote.version}: {format(quote.total)}
      </TextLink>
    </dd>
  );
}

/** What a finished event really cost. Everything here is agreed, so all of it is ink. */
export function FinalLedger({ event, action }: { event: EventRecord; action: ReactNode }) {
  const paid = CATEGORIES.filter((category) => event.costs[category] !== undefined);
  return (
    <section aria-labelledby="money">
      <LedgerHead title="What it cost" eventId={event.id} closed />
      <dl className="mt-4 border-t-2 border-ink">
        {paid.map((category) => (
          <Line key={category} name={CATEGORY_NAMES[category]}>
            <Figure value={event.costs[category] ?? ""} certainty="ink" />
          </Line>
        ))}
        <div className={classNames(ROW, "items-center! pt-4")}>
          <dt className="font-bold">Charged</dt>
          <dd className="max-narrow:hidden" />
          <dd className={classNames(AMOUNT, event.charged_amount !== null && "font-narrow text-[2.25rem] leading-none")}>
            {event.charged_amount === null ? (
              <span className="text-pencil">Not recorded</span>
            ) : (
              <Total value={event.charged_amount} pencil={false} />
            )}
          </dd>
        </div>
      </dl>
      <div className="mt-3">{action}</div>
    </section>
  );
}

function Line({ name, words, children }: { name: string; words?: ReactNode; children: ReactNode }) {
  return (
    <div className={classNames(ROW, "border-b border-rule py-3")}>
      <dt className="font-bold">{name}</dt>
      <dd className={classNames(WORDS, "empty:max-narrow:hidden")}>{words}</dd>
      <dd className={AMOUNT}>{children}</dd>
    </div>
  );
}

function Source({ line, eventId }: { line: Price["lines"][number]; eventId: string }) {
  if (line.basis === "override") return "Your number";
  if (line.basis === "selected_quote") {
    return (
      <TextLink href={quotesPath(eventId, line.category)} className="[overflow-wrap:anywhere]">
        {line.vendors.join(", ")}
      </TextLink>
    );
  }
  if (line.basis === "missing") return "Nothing to go on";
  if (!line.low_confidence) return `Middle of ${pastEventCount(line.match_count)}`;
  return (
    <>
      <span className="mark mx-0!">Low confidence</span> {pastEventCount(line.match_count)}
    </>
  );
}

function NoPrice() {
  return <span className="mark mx-0! font-bold whitespace-nowrap">No price yet</span>;
}

/** Dots under a figure this large need more room than Figure gives a body-sized one. */
function Total({ value, pencil }: { value: string; pencil: boolean }) {
  return (
    <span className={classNames("[&_*]:font-bold", pencil && "[&_.pencil]:underline-offset-[7px]")}>
      <Figure value={value} certainty={pencil ? "pencil" : "ink"} />
    </span>
  );
}
