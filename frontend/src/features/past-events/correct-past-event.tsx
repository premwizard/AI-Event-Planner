"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { LoadingLines } from "@/components/loading-lines";
import { Notice } from "@/components/notice";
import { PageHeading } from "@/components/page-heading";
import { TextLink } from "@/components/text-link";
import { useEventQuery, type EventRecord } from "@/features/event-workspace/event-api";
import { eventPath } from "@/features/events/event-queries";
import { ApiError, failureText, hasCode, messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { PAST_EVENTS_PATH, useCorrectPastEvent, useDeletePastEvent } from "./past-event-api";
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
  const [asking, setAsking] = useState(false);
  const correct = useCorrectPastEvent(event.id);
  const remove = useDeletePastEvent(event.id);
  const inUse = hasCode(remove.error, "past_event_in_use");

  function ask(open: boolean) {
    // Deleting cannot be stopped half way, so the question stays until there is an answer.
    if (remove.isPending || remove.isSuccess) return;
    remove.reset();
    setAsking(open);
  }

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
            <Button look="plain" className="ml-auto text-late" onClick={() => ask(true)}>Delete event</Button>
          </>
        }
      />
      <Dialog
        open={asking}
        onOpenChange={ask}
        title={inUse ? "This event has to stay" : `Delete ${event.name}?`}
        description={
          inUse
            ? "It has client quotes, which would be lost with it. You can still correct its numbers."
            : "Its costs will no longer count towards your prices. This cannot be undone."
        }
        actions={
          inUse ? (
            <Button onClick={() => ask(false)}>Close</Button>
          ) : (
            <>
              <Button
                busy={(remove.isPending || remove.isSuccess) && "Deleting"}
                onClick={() =>
                  remove.mutate(undefined, { onSuccess: () => router.push(PAST_EVENTS_PATH) })
                }
              >
                Delete event
              </Button>
              <Button look="plain" onClick={() => ask(false)}>Keep event</Button>
            </>
          )
        }
      >
        {remove.isError && !inUse && !isRedirecting(remove.error) && (
          <p role="alert" className="font-bold text-late">{failureText("Not deleted.", remove.error)}</p>
        )}
      </Dialog>
    </>
  );
}
