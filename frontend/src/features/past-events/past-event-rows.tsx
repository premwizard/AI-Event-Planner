"use client";

import Link from "next/link";
import { DayBlock } from "@/components/day-block";
import { Figure } from "@/components/figure";
import { eventPath } from "@/features/events/event-queries";
import { classNames } from "@/lib/class-names";
import { CATEGORIES, CATEGORY_NAMES, EVENT_TYPE_NAMES } from "@/lib/event-names";
import type { PastEvent } from "./past-event-api";
import { byYear } from "./past-event-years";

// Wide screens line every cost up in its own column, so events can be compared down the page.
// Narrow ones list the costs under the event, each with its name.
const COLUMNS = "aside:grid aside:grid-cols-[76px_minmax(0,1fr)_repeat(6,84px)_100px] aside:gap-x-3";
const CATEGORY_COLUMN = {
  venue: "aside:col-start-3",
  catering: "aside:col-start-4",
  photography: "aside:col-start-5",
  decor: "aside:col-start-6",
  music: "aside:col-start-7",
  other: "aside:col-start-8",
};

export function PastEventRows({ events }: { events: PastEvent[] }) {
  return (
    <div className="space-y-s6">
      {byYear(events).map(({ year, events: inYear }) => (
        <section key={year} aria-labelledby={`year-${year}`}>
          <div className={classNames(COLUMNS, "items-end border-b-2 border-ink pb-2")}>
            <h2 id={`year-${year}`} className="aside:col-span-2">{year}</h2>
            {[...CATEGORIES.map((category) => CATEGORY_NAMES[category]), "Charged"].map((name) => (
              <span key={name} aria-hidden="true" className="hidden text-right text-pencil aside:block">
                {name}
              </span>
            ))}
          </div>
          <ul>{inYear.map((event) => <PastEventRow key={event.id} event={event} />)}</ul>
        </section>
      ))}
    </div>
  );
}

function PastEventRow({ event }: { event: PastEvent }) {
  return (
    <li
      className={classNames(
        COLUMNS,
        "grid grid-cols-[76px_minmax(0,1fr)] items-center gap-x-3 border-b border-rule py-3",
      )}
    >
      <span className="self-start pt-0.5"><DayBlock day={event.event_date} past /></span>
      <EventName event={event} />
      <dl className="col-start-2 mt-2 max-w-[22rem] aside:contents">
        {CATEGORIES.map((category) => {
          const cost = event.costs[category];
          if (cost === undefined) return null;
          return (
            <Amount key={category} name={CATEGORY_NAMES[category]} value={cost} column={CATEGORY_COLUMN[category]} />
          );
        })}
        {event.charged_amount !== null && (
          <Amount name="Charged" value={event.charged_amount} column="aside:col-start-9" strong />
        )}
      </dl>
    </li>
  );
}

/** Leads to the event's own page. */
export function EventName({ event }: { event: Pick<PastEvent, "id" | "name" | "event_type" | "guest_count"> }) {
  const guests = event.guest_count === 1 ? "1 guest" : `${event.guest_count.toLocaleString("en-GB")} guests`;
  return (
    <div className="min-w-0">
      <Link href={eventPath(event.id)} className="font-bold [overflow-wrap:anywhere] hover:text-plum hover:underline">
        {event.name}
      </Link>
      <p className="text-pencil">{EVENT_TYPE_NAMES[event.event_type]}, {guests}</p>
    </div>
  );
}

interface AmountProps {
  name: string;
  value: string;
  column: string;
  strong?: boolean;
}

function Amount({ name, value, column, strong = false }: AmountProps) {
  return (
    <div className={classNames("flex justify-between gap-4 aside:row-start-1 aside:block aside:text-right", column)}>
      <dt className={classNames("aside:sr-only", strong ? "font-bold" : "text-pencil")}>{name}</dt>
      {/* All of these are agreed. Only the price is heavy, so it stands out from its costs. */}
      <dd className={classNames(!strong && "[&_*]:font-medium")}><Figure value={value} certainty="ink" /></dd>
    </div>
  );
}
