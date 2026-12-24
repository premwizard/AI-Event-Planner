"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/button";
import { PageHeading } from "@/components/page-heading";
import type { EventDetails, EventField } from "@/features/events/event-details";
import { EventForm } from "@/features/events/event-form";
import { mayHaveSaved } from "@/lib/api-error";
import { useEditEvent, type EventRecord } from "./event-api";

/** Takes the page's place, so the same form works here and for a new event. */
export function EditEvent({ event, onClose }: { event: EventRecord; onClose: () => void }) {
  const edit = useEditEvent(event.id);
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => page.current?.querySelector("input")?.focus(), []);

  // Sent, but the reply was lost. These may be saved, so putting one back is a change too.
  const [unsure, setUnsure] = useState<EventField[]>([]);

  function save(details: EventDetails, changes: Partial<EventDetails>) {
    const again = Object.fromEntries(unsure.map((field) => [field, details[field]]));
    const body = { ...again, ...changes };
    if (Object.keys(body).length === 0) return onClose();
    edit.mutate(body, {
      onSuccess: onClose,
      onError: (error) => {
        if (mayHaveSaved(error)) setUnsure(Object.keys(body) as EventField[]);
      },
    });
  }

  return (
    <div ref={page} className="max-w-[34rem]">
      <PageHeading>Edit event</PageHeading>
      <EventForm
        initial={event}
        submitLabel="Save"
        busy={edit.isPending && "Saving"}
        error={edit.error}
        onSubmit={save}
        otherAction={<Button look="plain" onClick={onClose}>Close</Button>}
      />
    </div>
  );
}
