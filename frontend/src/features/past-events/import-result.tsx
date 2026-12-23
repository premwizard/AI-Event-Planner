"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/button";
import { TextLink } from "@/components/text-link";
import { formatDay } from "@/lib/dates";
import { PAST_EVENTS_PATH, type ImportResult } from "./past-event-api";
import { PastEventRows } from "./past-event-rows";

// A file can hold 1,000 events. Drawing them all at once would freeze a phone.
const STEP = 100;

/** What is now saved, for checking against the sheet, and what was already there. */
export function ImportResultView({ result }: { result: ImportResult }) {
  const { imported, events, skipped = [] } = result;
  const [visible, setVisible] = useState(STEP);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const counted = (count: number) => (count === 1 ? "1 event" : `${count.toLocaleString("en-GB")} events`);
  return (
    <>
      <div className="pt-s6 pb-6">
        <h1 ref={heading} tabIndex={-1} className="outline-none">
          {imported === 0 ? "Nothing new to import" : `${counted(imported)} imported`}
        </h1>
        {imported > 0 && (
          <p className="mt-3 text-lead">Check them against your sheet. Open an event to correct it.</p>
        )}
        <TextLink href={PAST_EVENTS_PATH} look="go" className="mt-4">See all past events</TextLink>
      </div>
      {skipped.length > 0 && (
        <details className="mb-s6 max-w-[46rem]" open={imported === 0}>
          <summary className="min-h-target cursor-pointer py-2 font-bold">
            {skipped.length === 1 ? "1 event was" : `${counted(skipped.length)} were`} already here, so{" "}
            {skipped.length === 1 ? "it was" : "they were"} left alone
          </summary>
          <ul className="mt-2 border-t-2 border-ink">
            {skipped.map(({ row, name, event_date: day }) => (
              <li
                key={row}
                className="grid grid-cols-[60px_minmax(0,1fr)_auto] gap-x-4 border-b border-rule py-2"
              >
                <span className="text-pencil">Row {row}</span>
                <span className="[overflow-wrap:anywhere]">{name}</span>
                <time dateTime={day}>{formatDay(day)} {day.slice(0, 4)}</time>
              </li>
            ))}
          </ul>
        </details>
      )}
      <PastEventRows events={events.slice(0, visible)} />
      {events.length > visible && (
        <Button className="mt-6" onClick={() => setVisible(visible + STEP)}>
          Show {Math.min(STEP, events.length - visible)} more
        </Button>
      )}
    </>
  );
}
