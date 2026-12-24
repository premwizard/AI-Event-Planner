"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/button";
import { LoadingLines } from "@/components/loading-lines";
import { Notice } from "@/components/notice";
import { PageHeading } from "@/components/page-heading";
import { TextLink } from "@/components/text-link";
import { useEventQuery, type EventRecord } from "@/features/event-workspace/event-api";
import { eventPath } from "@/features/events/event-queries";
import { ApiError, messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { DeleteEvent } from "./delete-event";
import { PAST_EVENTS_PATH, useCorrectPastEvent } from "./past-event-api";
import { PastEventForm } from "./past-event-form";

export function CorrectPastEvent({ eventId }: { eventId: string }) {
  const { data: event, error, refetch, isFetching } = useEventQuery(eventId);
  if (event?.stage === "completed") return <CorrectForm event={event} />;

  const missing = event || (error instanceof ApiError && (error.status === 404 || error.status === 422));
  if (missing || (error && !isRedirecting(error))) {
    return (
      <div className="py-s7">
        <Notice
          alert
          level={1}
          title={missing ? "No such past event" : "This event did not load"}
          actions={
            missing ? (
              <TextLink href={PAST_EVENTS_PATH} look="go">See past events</TextLink>
            ) : (
              <Button look="go" busy={isFetching && "Loading"} onClick={() => refetch()}>Try again</Button>
            )
          }
        >
          {!missing && <p>Nothing has been lost. {messageFor(error)}</p>}
        </Notice>
      </div>
    );
  }
  return <div className="py-s7"><LoadingLines label="Loading the event" rows={6} /></div>;
}

function CorrectForm({ event }: { event: EventRecord }) {
  const router = useRouter();
  const correct = useCorrectPastEvent(event.id);

  return (
    <>
      <PageHeading>Correct {event.name}</PageHeading>
      <PastEventForm
        event={event}
        submitLabel="Save"
        busy={(correct.isPending || correct.isSuccess) && "Saving"}
        error={correct.error}
        onSubmit={(body) => correct.mutate(body, { onSuccess: () => router.push(eventPath(event.id)) })}
        otherAction={
          <>
            <TextLink href={eventPath(event.id)} look="plain">Cancel</TextLink>
            <DeleteEvent event={event} className="ml-auto" />
          </>
        }
      />
    </>
  );
}
