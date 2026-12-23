import { useInfiniteQuery } from "@tanstack/react-query";
import { Button } from "@/components/button";
import { Figure } from "@/components/figure";
import { TextLink } from "@/components/text-link";
import { isRedirecting } from "@/lib/query";
import { dayOfMoment, formatDay } from "@/lib/dates";
import { priceKeys, pricingApi, printPath } from "./pricing-queries";

const PAGE_SIZE = 5;

/** Client quotes saved before, newest first. Nothing is shown until there is one. */
export function EarlierQuotes({ eventId }: { eventId: string }) {
  const quotes = useInfiniteQuery({
    queryKey: priceKeys.quotes(eventId),
    queryFn: ({ pageParam, signal }) => pricingApi.quotes(eventId, PAGE_SIZE, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
  });
  const items = quotes.data?.pages.flatMap((page) => page.items) ?? [];
  const failed = quotes.isError && !isRedirecting(quotes.error);
  if (items.length === 0 && !failed) return null;

  return (
    <section className="mt-s7 max-w-[34rem]" aria-labelledby="earlier-quotes">
      <h2 id="earlier-quotes" className="text-lead">Client quotes</h2>
      <ul className="mt-2">
        {items.map((quote) => (
          <li
            key={quote.id}
            className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-4 border-t border-rule"
          >
            <TextLink look="plain" href={printPath(quote.id, eventId)}>Quote {quote.version}</TextLink>
            <span className="text-pencil">{formatDay(dayOfMoment(quote.created_at), "full")}</span>
            <Figure value={quote.total} certainty="ink" />
          </li>
        ))}
      </ul>
      {failed && (
        <p role="alert">
          {items.length > 0 ? "More quotes did not load. " : "Earlier quotes did not load. "}
          <Button
            look="plain"
            onClick={() => (items.length > 0 ? quotes.fetchNextPage() : quotes.refetch())}
          >
            Try again
          </Button>
        </p>
      )}
      {quotes.hasNextPage && !failed && (
        <Button
          look="plain"
          busy={quotes.isFetchingNextPage && "Loading"}
          onClick={() => quotes.fetchNextPage()}
        >
          Older quotes
        </Button>
      )}
    </section>
  );
}
