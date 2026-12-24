"use client";

import { TextLink } from "@/components/text-link";
import { useEventQuery } from "@/features/event-workspace/event-api";
import { eventPath } from "@/features/events/event-queries";
import { formatDay } from "@/lib/dates";
import { useMoney } from "@/lib/use-money";

/** Which event this is about, and the way back to it. */
export function EventLine({ eventId }: { eventId: string }) {
  const { data: event } = useEventQuery(eventId);
  const { format } = useMoney();
  if (!event) return <p className="min-h-6 pt-6" />;
  return (
    <p className="flex min-h-6 flex-wrap items-baseline gap-x-4 gap-y-1 pt-6">
      <TextLink href={eventPath(eventId)} className="font-bold [overflow-wrap:anywhere]">{event.name}</TextLink>
      <span className="text-pencil">
        {formatDay(event.event_date, "weekday")}, {format(String(event.guest_count))} guests
      </span>
    </p>
  );
}
