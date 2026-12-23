import type { ReactNode, Ref } from "react";
import { DayBlock } from "@/components/day-block";
import { daysUntil, formatDay } from "@/lib/dates";
import type { EventRecord } from "./event-api";

interface EventTitleProps {
  event: EventRecord;
  today: string | null;
  closed: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  action?: ReactNode;
}

export function EventTitle({ event, today, closed, headingRef, action }: EventTitleProps) {
  const { name, event_date: date, guest_count: guests, client_name: client } = event;
  const facts = [
    closed || !today ? formatDay(date, "full") : `${weekday(date)}, ${distance(daysUntil(date, today))}`,
    guests === 1 ? "1 guest" : `${guests.toLocaleString("en-GB")} guests`,
    // Imported past events name no client.
    client && `for ${client}`,
  ];
  return (
    <div className="flex items-center gap-6 pt-6 max-narrow:items-start max-narrow:gap-4">
      <span className="shrink-0">
        <DayBlock day={date} size="large" past={closed || (today !== null && date < today)} />
      </span>
      <div className="min-w-0">
        <h1 ref={headingRef} tabIndex={-1} className="outline-none [overflow-wrap:anywhere]">{name}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-x-4 text-pencil">
          <span className="min-w-0 [overflow-wrap:anywhere]">{facts.filter(Boolean).join(", ")}</span>
          {action}
        </p>
      </div>
    </div>
  );
}

function weekday(date: string): string {
  return formatDay(date, "weekday").split(" ")[0] ?? "";
}

function distance(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}
