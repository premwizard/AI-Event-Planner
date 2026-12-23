"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/button";
import { PageHeading } from "@/components/page-heading";
import { EventForm } from "@/features/events/event-form";
import { useEditEvent, type EventRecord } from "./event-api";

/** Takes the page's place, so the same form works here and for a new event. */
export function EditEvent({ event, onClose }: { event: EventRecord; onClose: () => void }) {
  const edit = useEditEvent(event.id);
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => page.current?.querySelector("input")?.focus(), []);
  return (
    <div ref={page} className="max-w-[34rem]">
      <PageHeading>Edit event</PageHeading>
      <EventForm
        initial={event}
        submitLabel="Save"
        busy={edit.isPending && "Saving"}
        error={edit.error}
        onSubmit={(details) => edit.mutate(details, { onSuccess: onClose })}
        otherAction={<Button look="plain" onClick={onClose}>Close</Button>}
      />
    </div>
  );
}
