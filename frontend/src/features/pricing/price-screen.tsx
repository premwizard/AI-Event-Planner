"use client";

import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/button";
import { Notice } from "@/components/notice";
import { TextLink } from "@/components/text-link";
import { eventPath } from "@/features/events/event-queries";
import { ApiError, messageFor } from "@/lib/api-error";
import { formatDay } from "@/lib/dates";
import { ACTIVE_STAGES, CATEGORIES, CATEGORY_NAMES, STAGE_NAMES } from "@/lib/event-names";
import { isRedirecting } from "@/lib/query";
import { HOME_PATH } from "@/lib/return-path";
import { useSession } from "@/lib/session";
import { useMoney } from "@/lib/use-money";
import { EarlierQuotes } from "./earlier-quotes";
import { PriceBuilder } from "./price-builder";
import { ROW } from "./price-line";
import { eventQuery, priceQuery, type EventOut } from "./pricing-queries";
import { countOf } from "./wording";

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
    <div className="mx-auto max-w-[1344px] pt-6 max-aside:pb-32">
      <EventLine eventId={eventId} event={event.data} />
      <div className="relative mt-4">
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

function EventLine({ eventId, event }: { eventId: string; event: EventOut | undefined }) {
  const { format } = useMoney();
  if (!event) return <p className="min-h-6" />;
  const closed = !ACTIVE_STAGES.includes(event.stage);
  const guests = countOf(format(String(event.guest_count)), "guest");
  return (
    <p className="flex min-h-6 flex-wrap items-baseline gap-x-4 gap-y-1">
      <TextLink href={eventPath(eventId)} className="font-bold [overflow-wrap:anywhere]">
        {event.name}
      </TextLink>
      <span className="text-pencil">
        {formatDay(event.event_date, "weekday")}, {guests}
      </span>
      {closed && <span className="font-bold">{STAGE_NAMES[event.stage]}</span>}
    </p>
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
      <div aria-hidden="true" className="mt-4 border-t-2 border-ink">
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
