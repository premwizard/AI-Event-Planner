"use client";

import Link from "next/link";
import { TextLink } from "@/components/text-link";
import { documentsPath, useDocuments } from "@/features/documents/document-api";
import { eventPath, pricePath } from "@/features/events/event-queries";
import { useLatestQuote } from "@/features/pricing/pricing-queries";
import { quotesPath, useQuotes } from "@/features/quotes/quote-api";
import { classNames } from "@/lib/class-names";
import { formatDay } from "@/lib/dates";
import { ACTIVE_STAGES, STAGE_NAMES } from "@/lib/event-names";
import { HOME_PATH } from "@/lib/return-path";
import { useMoney } from "@/lib/use-money";
import type { EventRecord } from "./event-api";

export type EventPart = "overview" | "price" | "quotes" | "documents";

interface EventNavProps {
  eventId: string;
  /** Undefined while it loads. The menu keeps its place meanwhile. */
  event: Pick<EventRecord, "name" | "event_date" | "guest_count" | "stage"> | undefined;
  current: EventPart;
}

interface Tab {
  part: EventPart;
  name: string;
  href: string;
}

/** The same menu at the top of every page of an event, so each part is one press away. */
export function EventNav({ eventId, event, current }: EventNavProps) {
  const { format } = useMoney();
  const closed = event !== undefined && !ACTIVE_STAGES.includes(event.stage);
  return (
    <div className="pt-4">
      <p className="flex min-h-6 flex-wrap items-baseline gap-x-4 gap-y-1">
        <TextLink href={HOME_PATH}>All events</TextLink>
        {/* The overview has the name and the date as its heading. */}
        {event && current !== "overview" && (
          <>
            <TextLink href={eventPath(eventId)} className="font-bold [overflow-wrap:anywhere]">{event.name}</TextLink>
            <span className="text-pencil">
              {formatDay(event.event_date, "weekday")}, {format(String(event.guest_count))}{" "}
              {event.guest_count === 1 ? "guest" : "guests"}
            </span>
            {closed && <span className="font-bold">{STAGE_NAMES[event.stage]}</span>}
          </>
        )}
      </p>
      {!event ? (
        <div className="mt-2 min-h-12 border-b border-rule" />
      ) : closed ? (
        <ClosedTabs eventId={eventId} current={current} />
      ) : (
        <Tabs tabs={tabsOf(eventId)} current={current} />
      )}
    </div>
  );
}

function tabsOf(eventId: string, priceName = "Price"): Tab[] {
  return [
    { part: "overview", name: "Overview", href: eventPath(eventId) },
    { part: "price", name: priceName, href: pricePath(eventId) },
    { part: "quotes", name: "Vendor quotes", href: quotesPath(eventId) },
    { part: "documents", name: "Documents", href: documentsPath(eventId) },
  ];
}

/** Nothing can be added any more, so only what is there is named. */
function ClosedTabs({ eventId, current }: { eventId: string; current: EventPart }) {
  const clientQuote = useLatestQuote(eventId);
  const vendorQuotes = useQuotes(eventId);
  const documents = useDocuments(eventId);
  const shown: Record<EventPart, boolean> = {
    overview: true,
    price: Boolean(clientQuote.data) || clientQuote.isError,
    quotes: hasItems(vendorQuotes),
    documents: hasItems(documents),
  };
  // The price of a closed event is read-only, and lists every client quote.
  const tabs = tabsOf(eventId, "Client quotes").filter(({ part }) => shown[part] || part === current);
  return <Tabs tabs={tabs} current={current} />;
}

function Tabs({ tabs, current }: { tabs: Tab[]; current: EventPart }) {
  return (
    <nav aria-label="This event" className="mt-2 flex flex-wrap gap-x-6 border-b border-rule max-narrow:gap-x-4">
      {tabs.map(({ part, name, href }) => (
        <Link
          key={part}
          href={href}
          aria-current={part === current ? "page" : undefined}
          className={classNames(
            "-mb-px flex min-h-12 items-center border-y-3 border-transparent font-bold hover:text-plum",
            part === current && "border-b-plum text-plum",
          )}
        >
          {name}
        </Link>
      ))}
    </nav>
  );
}

/** Also true for a list that did not load: its own page then says why. */
function hasItems({ data, isError }: { data: { items: unknown[] } | undefined; isError: boolean }): boolean {
  return data ? data.items.length > 0 : isError;
}
