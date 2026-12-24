"use client";

import { useEventQuery } from "@/features/event-workspace/event-api";
import { EventNav, type EventPart } from "@/features/event-workspace/event-nav";

/** Which event a page is about, and the way to its other parts. */
export function EventLine({ eventId, part = "quotes" }: { eventId: string; part?: EventPart }) {
  const { data: event } = useEventQuery(eventId);
  return <EventNav eventId={eventId} event={event} current={part} />;
}
