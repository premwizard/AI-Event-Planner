"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { OpenCalendar } from "@/features/account/open-calendar";
import { LeaveDialog } from "@/features/settings/leave-dialog";
import { useLeaveWarning } from "@/features/settings/use-leave-warning";
import { apiFetch, type Schemas } from "@/lib/api";
import { mayHaveSaved } from "@/lib/api-error";
import { useToday } from "@/lib/use-today";
import { draftFrom, isFilledIn, isUsableDay, type EventDetails } from "./event-details";
import { EventForm } from "./event-form";
import { eventKeys, eventPath } from "./event-queries";
import { RunUpMarks } from "./run-up-marks";

export function NewEvent() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const today = useToday();
  const [draft, setDraft] = useState(draftFrom);
  const day = draft.event_date;

  const create = useMutation({
    mutationFn: (body: EventDetails) =>
      apiFetch<Schemas["EventOut"]>("/events", { method: "POST", body }),
    onSuccess: (event) => {
      void queryClient.invalidateQueries({ queryKey: eventKeys.all });
      router.push(eventPath(event.id));
    },
    onError: (error) => {
      // The planner is asked to check the list, so it must not come from memory.
      if (mayHaveSaved(error)) void queryClient.invalidateQueries({ queryKey: eventKeys.all });
    },
  });
  // Stays busy until the event opens, so a second press cannot add the event twice.
  const saving = create.isPending || create.isSuccess;
  const leaving = useLeaveWarning(isFilledIn(draft) && !create.isSuccess);

  return (
    // The same columns as the events screen, so the day lands where that screen will show it.
    <div className="flex gap-6">
      <div className="w-[330px] pt-s6 max-review:mx-auto max-review:w-full max-review:max-w-[420px] max-review:pt-6">
        <h1 className="mb-6 border-b-2 border-ink pb-4">New event</h1>
        <EventForm
          submitLabel="Add event"
          busy={saving && "Saving"}
          error={create.error}
          onSubmit={(details) => create.mutate(details)}
          onDraftChange={setDraft}
        />
      </div>
      <div aria-hidden="true" className="relative -mb-s7 flex flex-1 max-review:hidden">
        <OpenCalendar />
        {today && isUsableDay(day) && day >= today && (
          <div className="absolute top-[200px] right-[120px] left-0 h-[76px]">
            <RunUpMarks eventDay={day} today={today} booked={false} />
          </div>
        )}
      </div>
      <LeaveDialog leaving={leaving} description="What you typed for this event will be lost." />
    </div>
  );
}
