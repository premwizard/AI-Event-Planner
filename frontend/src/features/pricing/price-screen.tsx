"use client";

import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/button";
import { Notice } from "@/components/notice";
import { TextLink } from "@/components/text-link";
import { EventNav } from "@/features/event-workspace/event-nav";
import { ApiError, messageFor } from "@/lib/api-error";
import { CATEGORIES, CATEGORY_NAMES } from "@/lib/event-names";
import { isRedirecting } from "@/lib/query";
import { HOME_PATH } from "@/lib/return-path";
import { useSession } from "@/lib/session";
import { EarlierQuotes } from "./earlier-quotes";
import { PriceBuilder } from "./price-builder";
import { ROW } from "./price-line";
import { eventQuery, priceQuery, type EventOut } from "./pricing-queries";

export function PriceScreen({ eventId }: { eventId: string }) {
  const { session } = useSession();
  const event = useQuery(eventQuery(eventId));
  const price = useQuery(priceQuery(eventId));

  const failure = [event, price].find((one) => !one.data && one.error)?.error;
  // 422 is an address that never was an event id.
  if (failure instanceof ApiError && [404, 422].includes(failure.status) && !isRedirecting(failure)) {
    return (
      <div className="pt-s6">
        <Notice
          level={1}
          title="Event not found"
          actions={<TextLink look="go" href={HOME_PATH}>See your events</TextLink>}
        />
      </div>
    );
  }

  return (
    <div className="max-w-[1344px] max-aside:pb-32">
      <EventNav eventId={eventId} event={event.data} current="price" />
      <div className="relative mt-6">
        <h1>Price</h1>
        {failure && !isRedirecting(failure) ? (
          <div className="pt-s6">
            <Notice
              alert
              title="The price did not load"
              actions={
                <Button
                  look="go"
                  onClick={() => [event, price].forEach((one) => one.error && one.refetch())}
                >
                  Try again
                </Button>
              }
            >
              <p>Nothing has been lost. {messageFor(failure)}</p>
            </Notice>
          </div>
        ) : event.data && price.data && session.status === "signed-in" ? (
          <PriceBuilder
            // Drafts belong to one person and one event.
            key={`${session.userId} ${eventId}`}
            userId={session.userId}
            event={event.data}
            saved={price.data}
          />
        ) : (
          <LoadingPrice event={event.data} />
        )}
      </div>
      <EarlierQuotes eventId={eventId} />
    </div>
  );
}

/** The real lines, still without numbers, so nothing jumps when they arrive. */
function LoadingPrice({ event }: { event: EventOut | undefined }) {
  const names = event
    ? CATEGORIES.filter((one) => event.needed_categories.includes(one)).map((one) => CATEGORY_NAMES[one])
    : ["", "", ""];
  return (
    <>
      <p role="status" className="sr-only">Loading the price</p>
      <div aria-hidden="true" className="mt-4 border-t-2 border-ink aside:mt-11">
        {names.map((name, index) => (
          <div key={index} className={`${ROW} min-h-[84px] border-b border-rule`}>
            {name ? <p className="font-narrow text-[1.375rem] font-bold">{name}</p> : <Ghost />}
            <Ghost className="mx-6 max-aside:hidden" />
            <Ghost />
            <Ghost className="max-aside:hidden" />
          </div>
        ))}
      </div>
    </>
  );
}

const Ghost = ({ className = "" }: { className?: string }) => (
  <span className={`loading-line block ${className}`} />
);
