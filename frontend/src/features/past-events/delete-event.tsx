"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { TextLink } from "@/components/text-link";
import type { EventRecord } from "@/features/event-workspace/event-api";
import { pricePath } from "@/features/events/event-queries";
import { classNames } from "@/lib/class-names";
import { failureText, hasCode } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { PAST_EVENTS_PATH, useDeletePastEvent } from "./past-event-api";

interface DeleteEventProps {
  /** Completed or cancelled. The API keeps every other one. */
  event: Pick<EventRecord, "id" | "name" | "stage">;
  className?: string;
}

/** Asks once and names everything that goes. An event with client quotes has to stay. */
export function DeleteEvent({ event, className }: DeleteEventProps) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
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
      <Button look="plain" className={classNames("text-late", className)} onClick={() => ask(true)}>
        Delete event
      </Button>
      <Dialog
        open={asking}
        onOpenChange={ask}
        title={inUse ? "This event has to stay" : `Delete ${event.name}?`}
        description={inUse ? "It has client quotes, which would be lost with it." : whatGoes(event)}
        actions={
          inUse ? (
            <>
              <TextLink look="alt" href={pricePath(event.id)}>See the client quotes</TextLink>
              <Button look="plain" onClick={() => ask(false)}>Close</Button>
            </>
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

/** Only a completed event has recorded costs, and only those count towards later prices. */
function whatGoes({ stage }: DeleteEventProps["event"]): string {
  const papers = "tasks, vendor quotes, and documents with their files";
  return stage === "completed"
    ? `This also deletes its costs, ${papers}. Its costs will no longer count towards your prices. This cannot be undone.`
    : `This also deletes its ${papers}. This cannot be undone.`;
}
