"use client";

import Link from "next/link";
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
import { ChoiceFailures } from "./choice-failures";
import { ChosenBar } from "./chosen-bar";
import { ComparisonTable } from "./comparison-table";
import { EventLine } from "./event-line";
import { newQuotePath, quotesPath, useComparison, useQuotes, type Comparison, type QuoteSummary } from "./quote-api";
import { UncheckedQuotes } from "./unchecked-quotes";
import { useChoices, type Choices } from "./use-choices";

interface QuotesScreenProps {
  eventId: string;
  /** From the address. Anything else opens the first category. */
  wanted: string | undefined;
}

export function QuotesScreen({ eventId, wanted }: QuotesScreenProps) {
  const event = useEventQuery(eventId);
  const quotes = useQuotes(eventId);
  // Kept here, so that a choice that fails is still reported after opening another category.
  const choices = useChoices();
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
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <h1>Vendor quotes</h1>
        {open && <TextLink look="alt" href={newQuotePath(eventId)}>Add a quote</TextLink>}
      </div>
      {failed ? (
        <div className="pt-6">
          <LoadError error={failed.error} busy={failed.isFetching} onRetry={() => void failed.refetch()} />
        </div>
      ) : category && quotes.data ? (
        <>
          <UncheckedQuotes eventId={eventId} quotes={all} readOnly={!open} />
          <CategoryNav eventId={eventId} categories={offered} current={category} quoted={quoted} />
          <CategoryQuotes key={category} eventId={eventId} category={category} quotes={all} choices={choices} readOnly={!open} />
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
  quotes: QuoteSummary[];
  choices: Choices;
  readOnly: boolean;
}

function CategoryQuotes({ eventId, category, quotes, choices, readOnly }: CategoryQuotesProps) {
  const compared = useComparison(eventId, category);
  const price = usePriceQuery(eventId);
  const { data: comparison, error, refetch, isFetching } = compared;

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
  const failures = <ChoiceFailures failed={choices.failed} quotes={quotes} />;
  if (comparison.quotes.length === 0) {
    return <>{failures}<NoQuotes comparison={comparison} readOnly={readOnly} /></>;
  }

  // The bar shows both: the comparison knows what is paid twice.
  const outdated = [price, compared].filter(didNotLoad);
  async function retry(): Promise<boolean> {
    const results = await Promise.all(outdated.map((query) => query.refetch()));
    return results.every((result) => result.isSuccess);
  }
  return (
    // Room for the bar at its highest, with a message and large amounts.
    <div className="clear-of-bar [--bar-room:11rem] max-narrow:[--bar-room:18rem]">
      <ComparisonTable
        eventId={eventId}
        comparison={comparison}
        pending={choices.pending}
        readOnly={readOnly}
        onSelect={choices.choose}
      />
      {failures}
      {!readOnly && (price.data || outdated.length > 0) && (
        <ChosenBar
          eventId={eventId}
          comparison={comparison}
          price={price.data}
          busy={Object.keys(choices.pending).length > 0}
          failed={outdated.length > 0}
          retrying={outdated.some((query) => query.isFetching)}
          onRetry={retry}
        />
      )}
    </div>
  );
}

type LoadState = Pick<ReturnType<typeof usePriceQuery>, "data" | "error" | "errorUpdateCount">;

/** Also true during another try, which clears the error of a query that never had data. */
function didNotLoad({ data, error, errorUpdateCount }: LoadState | ReturnType<typeof useComparison>): boolean {
  return error ? !isRedirecting(error) : !data && errorUpdateCount > 0;
}

function NoQuotes({ comparison, readOnly }: { comparison: Comparison; readOnly: boolean }) {
  const { format } = useMoney();
  const name = CATEGORY_NAMES[comparison.category].toLowerCase();
  if (readOnly) return <p className="mt-6 text-lead">No {name} quotes.</p>;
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
