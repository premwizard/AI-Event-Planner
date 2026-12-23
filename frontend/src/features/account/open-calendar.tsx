"use client";

import { axisPosition, MONTH_LABEL_ROOM, monthMarks } from "@/lib/run-up";
import { useToday } from "@/lib/use-today";

/**
 * The events screen before it has events: the same axis in the same place, so signing in
 * fills the calendar instead of replacing the page. For the eye only.
 */
export function OpenCalendar() {
  const today = useToday();
  if (!today) return null;
  return (
    <div aria-hidden="true" className="relative mr-[120px] flex-1 font-narrow text-[1rem] font-semibold">
      <div
        className="absolute inset-y-0 border-l-2 border-ink pt-s7 pl-1.5 font-bold"
        style={{ left: `${axisPosition(0)}%` }}
      >
        {/* Early in a month, the next month's line would run through the word. */}
        <span className="relative z-1 bg-page">Today</span>
      </div>
      {monthMarks(today).map(({ name, daysAhead }) => (
        <div
          key={name}
          className="absolute inset-y-0 border-l border-rule pt-s7 pl-1.5 text-pencil"
          style={{ left: `${axisPosition(daysAhead)}%` }}
        >
          {daysAhead >= MONTH_LABEL_ROOM && name}
        </div>
      ))}
    </div>
  );
}
