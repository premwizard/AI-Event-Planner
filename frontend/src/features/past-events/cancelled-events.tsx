"use client";

import { Button } from "@/components/button";
import { DayBlock } from "@/components/day-block";
import { isRedirecting } from "@/lib/query";
import { useCancelledEvents } from "./past-event-api";
import { EventName } from "./past-event-rows";
import { ShowMore } from "./show-more";

/** Events that never took place. Nothing is shown until there is one. */
export function CancelledEvents() {
  const list = useCancelledEvents();
  const events = list.data?.pages.flatMap((page) => page.items) ?? [];
  const failed = !list.data && list.isError && !isRedirecting(list.error);

  if (failed) {
    return (
      <p role="alert" className="mt-s6">
        Cancelled events did not load.{" "}
        <Button look="plain" busy={list.isFetching && "Loading"} onClick={() => list.refetch()}>Try again</Button>
      </p>
    );
  }
  if (events.length === 0) return null;
  return (
    <section aria-labelledby="cancelled" className="mt-s6">
      <h2 id="cancelled" className="border-b-2 border-ink pb-2">Cancelled</h2>
      {/* One column for all the days, as wide as the longest. */}
      <ul className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
        {events.map((event) => (
          <li
            key={event.id}
            className="col-span-2 grid grid-cols-subgrid items-center border-b border-rule py-3"
          >
            <span className="self-start pt-0.5"><DayBlock day={event.event_date} past showYear /></span>
            <EventName event={event} />
          </li>
        ))}
      </ul>
      <ShowMore list={list}>Show more cancelled events</ShowMore>
    </section>
  );
}
