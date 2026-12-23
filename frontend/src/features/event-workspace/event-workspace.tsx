"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/button";
import { LoadingLines } from "@/components/loading-lines";
import { Notice } from "@/components/notice";
import { TextLink } from "@/components/text-link";
import { TaskSection } from "@/features/tasks/task-section";
import { APP_NAME } from "@/lib/app-name";
import { ApiError, messageFor } from "@/lib/api-error";
import { HOME_PATH } from "@/lib/return-path";
import { isRedirecting } from "@/lib/query";
import { useToday } from "@/lib/use-today";
import { CompletionForm } from "./completion-form";
import { EditEvent } from "./edit-event";
import { useEventQuery, usePriceQuery, type EventRecord } from "./event-api";
import { EventTitle } from "./event-title";
import { FinalLedger, PriceLedger } from "./ledger";
import { StageActions } from "./stage-actions";
import { StageTrack } from "./stage-track";
import { useCompleting } from "./use-completing";

export function EventWorkspace({ eventId }: { eventId: string }) {
  const { data: event, error, refetch, isFetching } = useEventQuery(eventId);

  if (event) return <LoadedEvent event={event} />;
  if (error && !isRedirecting(error)) {
    // 422 is an address that was never an event id.
    const missing = error instanceof ApiError && (error.status === 404 || error.status === 422);
    return (
      <div className="py-s7">
        <Notice
          alert
          level={1}
          title={missing ? "No such event" : "This event did not load"}
          actions={
            missing ? (
              <TextLink href={HOME_PATH} look="go">See your events</TextLink>
            ) : (
              <Button look="go" busy={isFetching && "Loading"} onClick={() => refetch()}>Try again</Button>
            )
          }
        >
          <p>{missing ? "The link may be incomplete." : `Nothing has been lost. ${messageFor(error)}`}</p>
        </Notice>
      </div>
    );
  }
  return <div className="py-s7"><LoadingLines label="Loading the event" rows={6} /></div>;
}

function LoadedEvent({ event }: { event: EventRecord }) {
  const today = useToday();
  const price = usePriceQuery(event.id);
  const [completing, stopCompleting] = useCompleting();
  const [editing, setEditing] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const completed = event.stage === "completed";
  const closed = completed || event.stage === "cancelled";
  const canComplete = !closed && today !== null && event.event_date <= today;

  useEffect(() => {
    document.title = `${event.name}, ${APP_NAME}`;
  }, [event.name]);

  // Closing the event or its edit form removes the control in use, so focus goes to the event.
  const view = editing ? "edit" : closed ? "closed" : "open";
  const lastView = useRef(view);
  useEffect(() => {
    if (view !== lastView.current) heading.current?.focus();
    lastView.current = view;
  }, [view]);

  function backToEvent() {
    stopCompleting();
    heading.current?.focus();
  }

  if (editing && !closed) return <EditEvent event={event} onClose={() => setEditing(false)} />;

  const title = (
    <EventTitle
      event={event}
      today={today}
      closed={closed}
      headingRef={heading}
      action={!closed && !completing && <EditButton onClick={() => setEditing(true)} />}
    />
  );

  if (completing && canComplete) {
    return (
      <>
        {title}
        {price.isPending ? (
          <div className="mt-s6 max-w-[46rem]"><LoadingLines label="Loading the price" /></div>
        ) : (
          <CompletionForm
            event={event}
            price={price.data}
            onClose={backToEvent}
            onCompleted={backToEvent}
          />
        )}
      </>
    );
  }

  return (
    <>
      {title}
      {event.stage === "cancelled" ? (
        <p className="mt-6 text-lead font-bold">Cancelled</p>
      ) : (
        <StageTrack stage={event.stage} />
      )}
      {!closed && (
        <StageActions
          event={event}
          canComplete={canComplete}
          completeIsMain={price.data?.complete === true}
        />
      )}
      <div className="mt-6 grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] items-start gap-x-16 gap-y-s6 max-aside:gap-x-10 max-review:grid-cols-[minmax(0,1fr)]">
        {completed ? (
          <FinalLedger
            event={event}
            action={<TextLink href={`/past-events/${event.id}`} look="plain">Correct these numbers</TextLink>}
          />
        ) : (
          // Stays in view beside a long task list.
          <div className="review:sticky review:top-6">
            <PriceLedger event={event} closed={closed} />
          </div>
        )}
        <TaskSection eventId={event.id} eventDate={event.event_date} closed={closed} />
      </div>
    </>
  );
}

/** As easy to press as any button, without pushing the line of facts apart. */
function EditButton({ onClick }: { onClick: () => void }) {
  return <Button look="plain" className="-my-2.5" onClick={onClick}>Edit</Button>;
}
