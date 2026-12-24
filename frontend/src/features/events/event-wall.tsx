"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/button";
import { messageFor } from "@/lib/api-error";
import { findEvents, groupEvents, type EventGroups, type OverviewItem } from "./event-groups";
import { EventRow } from "./event-row";
import { useNewPage } from "./use-new-page";

const NEEDS_YOU_ID = "needs-you";

interface EventWallProps {
  events: OverviewItem[];
  pageCount: number;
  today: string;
  /** Typed in the find field. Empty shows every event. */
  finding: string;
  hasMore: boolean;
  loadingMore: boolean;
  moreError: unknown;
  onShowMore: () => void;
}

/** Every loaded event on one shared axis, the ones waiting for the planner first. */
export function EventWall(props: EventWallProps) {
  const { events, pageCount, today, finding, hasMore, loadingMore, moreError, onShowMore } = props;
  const found = findEvents(events, finding);
  const { needsYou, onTrack } = groupEvents(found, today);
  const wall = useRef<HTMLDivElement>(null);
  const [arrived, setArrived] = useState({ shown: 0, needing: 0 });

  useNewPage({
    wall,
    pageCount,
    eventIds: events.map((event) => event.id),
    onNewPage: (ids) => {
      const needing = needsYou.filter((event) => ids.includes(event.id)).length;
      setArrived({ shown: ids.length, needing });
    },
  });

  return (
    // The browser's own scroll anchoring is off, because useNewPage keeps the position itself.
    <div ref={wall} className="[overflow-anchor:none]">
      <Group id={NEEDS_YOU_ID} title="Needs you" events={needsYou} today={today} urgent />
      <Group id="on-track" title="On track" events={onTrack} today={today} />

      {finding && found.length === 0 && (
        <p className="border-t-2 border-ink py-6 text-lead [overflow-wrap:anywhere]">No event fits “{finding}”.</p>
      )}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-rule pt-6 empty:hidden">
        {hasMore && (
          <Button busy={loadingMore && "Loading"} onClick={onShowMore}>
            {moreError ? "Try again" : "Show more"}
          </Button>
        )}
        {Boolean(moreError) && !loadingMore && (
          <p role="alert" className="font-bold text-late">{messageFor(moreError)}</p>
        )}
        {finding && hasMore && <p>Only the events loaded so far were searched.</p>}
        {/* The group they joined is above, where they would otherwise go unnoticed. */}
        {arrived.needing > 0 && (
          <a href={`#${NEEDS_YOU_ID}`} className="underlined">
            {arrived.needing} more {arrived.needing === 1 ? "needs" : "need"} you
          </a>
        )}
      </div>
      <p role="status" className="sr-only">
        {finding
          ? `${found.length} ${found.length === 1 ? "event" : "events"} found`
          : arrived.shown > 0 && `${arrived.shown} more events shown`}
      </p>
    </div>
  );
}

interface GroupProps {
  id: string;
  title: string;
  events: EventGroups[keyof EventGroups];
  today: string;
  /** Its first event gets the one filled button. */
  urgent?: boolean;
}

function Group({ id, title, events, today, urgent = false }: GroupProps) {
  if (events.length === 0) return null;
  return (
    <section aria-labelledby={id}>
      <h2 id={id} tabIndex={-1} className="pt-6 pb-2 text-lead outline-none">{title}</h2>
      <ul>
        {events.map((event, index) => (
          <EventRow key={event.id} event={event} today={today} mostUrgent={urgent && index === 0} />
        ))}
      </ul>
    </section>
  );
}
