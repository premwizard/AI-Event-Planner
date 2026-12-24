"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/button";
import { LoadingLines } from "@/components/loading-lines";
import { Notice } from "@/components/notice";
import { TextLink } from "@/components/text-link";
import { useEventQuery, usePriceQuery } from "@/features/event-workspace/event-api";
import { messageFor } from "@/lib/api-error";
import { classNames } from "@/lib/class-names";
import { ACTIVE_STAGES, CATEGORIES, CATEGORY_NAMES, type Category } from "@/lib/event-names";
import { isRedirecting } from "@/lib/query";
import { useMoney } from "@/lib/use-money";
import { ChosenBar } from "./chosen-bar";
import { ComparisonTable } from "./comparison-table";
import { EventLine } from "./event-line";
import { newQuotePath, quotesPath, useComparison, useQuotes, useSelectQuote, type Comparison } from "./quote-api";
import { UncheckedQuotes } from "./unchecked-quotes";

interface QuotesScreenProps {
  eventId: string;
  /** From the address. Anything else opens the first category. */
  wanted: string | undefined;
}

export function QuotesScreen({ eventId, wanted }: QuotesScreenProps) {
  const event = useEventQuery(eventId);
  const quotes = useQuotes(eventId);
  const all = quotes.data?.items ?? [];
  const quoted = new Set(all.filter((quote) => quote.status === "confirmed").flatMap((q) => q.categories));
  const offered = CATEGORIES.filter(
    (one) => quoted.has(one) || one === wanted || event.data?.needed_categories.includes(one),
  );
  const category =
    offered.find((one) => one === wanted) ?? offered.find((one) => quoted.has(one)) ?? offered[0];
  const open = event.data ? ACTIVE_STAGES.includes(event.data.stage) : false;
  const failed = [event, quotes].find((one) => one.error && !one.data && !isRedirecting(one.error));

  return (
    <>
      <EventLine eventId={eventId} />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <h1>Vendor quotes</h1>
        {open && <TextLink look="alt" href={newQuotePath(eventId)}>Add a quote</TextLink>}
      </div>
      {failed ? (
        <div className="pt-6">
          <LoadError error={failed.error} busy={failed.isFetching} onRetry={() => void failed.refetch()} />
        </div>
      ) : category && quotes.data ? (
        <>
          <UncheckedQuotes eventId={eventId} quotes={all} />
          <CategoryNav eventId={eventId} categories={offered} current={category} quoted={quoted} />
          <CategoryQuotes key={category} eventId={eventId} category={category} readOnly={!open} />
        </>
      ) : (
        <div className="pt-6"><LoadingLines label="Loading the quotes" rows={5} /></div>
      )}
    </>
  );
}

interface CategoryNavProps {
  eventId: string;
  categories: Category[];
  current: Category;
  quoted: Set<Category>;
}

function CategoryNav({ eventId, categories, current, quoted }: CategoryNavProps) {
  return (
    <nav aria-label="Categories" className="mt-6 flex flex-wrap gap-x-6 border-b border-rule">
      {categories.map((category) => (
        <Link
          key={category}
          href={quotesPath(eventId, category)}
          aria-current={category === current ? "page" : undefined}
          className={classNames(
            "border-b-3 border-transparent py-2.5 font-narrow text-lead font-bold hover:text-plum",
            category === current && "border-b-ink",
            !quoted.has(category) && "text-pencil",
          )}
        >
          {CATEGORY_NAMES[category]}
        </Link>
      ))}
    </nav>
  );
}

interface CategoryQuotesProps {
  eventId: string;
  category: Category;
  readOnly: boolean;
}

function CategoryQuotes({ eventId, category, readOnly }: CategoryQuotesProps) {
  const { data: comparison, error, refetch, isFetching } = useComparison(eventId, category);
  const price = usePriceQuery(eventId);
  const select = useSelectQuote();
  // Choices on their way to the API. Shown at once, and taken back when saving fails.
  const [pending, setPending] = useState<Record<string, boolean>>({});

  if (!comparison) {
    return (
      <div className="pt-6">
        {error && !isRedirecting(error) ? (
          <LoadError error={error} busy={isFetching} onRetry={() => void refetch()} />
        ) : (
          <LoadingLines label="Loading the quotes" rows={5} />
        )}
      </div>
    );
  }
  if (comparison.quotes.length === 0) return <NoQuotes comparison={comparison} />;

  function choose(id: string, selected: boolean) {
    setPending((now) => ({ ...now, [id]: selected }));
    const settle = () =>
      setPending((now) => Object.fromEntries(Object.entries(now).filter(([key]) => key !== id)));
    // Not mutate(), which forgets the first of two quick choices.
    select.mutateAsync({ id, selected }).then(settle, settle);
  }
  return (
    <div className="clear-of-bar">
      <ComparisonTable
        eventId={eventId}
        comparison={comparison}
        pending={pending}
        readOnly={readOnly}
        onSelect={choose}
      />
      {select.isError && !isRedirecting(select.error) && (
        <p role="alert" className="mt-4 font-bold text-late">Your choice was not saved. {messageFor(select.error)}</p>
      )}
      {price.data && !readOnly && (
        <ChosenBar eventId={eventId} comparison={comparison} price={price.data} busy={select.isPending} />
      )}
    </div>
  );
}

function NoQuotes({ comparison }: { comparison: Comparison }) {
  const { format } = useMoney();
  const name = CATEGORY_NAMES[comparison.category].toLowerCase();
  return (
    <p className="mt-6 max-w-[34rem] text-lead">
      No {name} quotes to compare yet.{" "}
      {comparison.past_amount !== null &&
        `The price uses ${format(comparison.past_amount)} from past events until you choose one.`}
    </p>
  );
}

function LoadError({ error, busy, onRetry }: { error: unknown; busy: boolean; onRetry: () => void }) {
  return (
    <Notice
      alert
      title="The quotes did not load"
      actions={<Button look="go" busy={busy && "Loading"} onClick={onRetry}>Try again</Button>}
    >
      <p>Your choices are saved. {messageFor(error)}</p>
    </Notice>
  );
}
