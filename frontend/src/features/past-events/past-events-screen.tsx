"use client";

import { useState } from "react";
import { Button } from "@/components/button";
import { FindField } from "@/components/find-field";
import { LoadingLines } from "@/components/loading-lines";
import { Notice } from "@/components/notice";
import { PageHeading } from "@/components/page-heading";
import { TextLink } from "@/components/text-link";
import { messageFor } from "@/lib/api-error";
import { EVENT_TYPE_NAMES } from "@/lib/event-names";
import { matchesWords } from "@/lib/find";
import { isRedirecting } from "@/lib/query";
import { CancelledEvents } from "./cancelled-events";
import { PAST_EVENTS_PATH, usePastEvents } from "./past-event-api";
import { PastEventRows } from "./past-event-rows";
import { ShowMore } from "./show-more";

export const IMPORT_PATH = `${PAST_EVENTS_PATH}/import`;
export const ADD_PATH = `${PAST_EVENTS_PATH}/new`;

export function PastEventsScreen() {
  const list = usePastEvents();
  const events = list.data?.pages.flatMap((page) => page.items);
  const [typed, setTyped] = useState("");
  const finding = typed.trim();
  const found = events?.filter((event) =>
    matchesWords(finding, [event.name, EVENT_TYPE_NAMES[event.event_type], event.event_date.slice(0, 4)]),
  );

  if (events?.length === 0) {
    return (
      <>
        <PageHeading>Past events</PageHeading>
        <Notice
          title="Start with what you have done"
          actions={
            <>
              <TextLink href={IMPORT_PATH} look="go">Import a spreadsheet</TextLink>
              <TextLink href={ADD_PATH} look="alt">Add one event</TextLink>
            </>
          }
        >
          <p>What your past events cost becomes the suggested price of the next one.</p>
        </Notice>
        <CancelledEvents />
      </>
    );
  }
  return (
    <>
      <PageHeading
        action={
          <span className="flex gap-3 max-narrow:gap-2">
            <TextLink href={ADD_PATH} look="alt">Add an event</TextLink>
            <TextLink href={IMPORT_PATH} look="alt">Import</TextLink>
          </span>
        }
      >
        Past events
      </PageHeading>
      {found ? (
        <>
          <div className="mb-6">
            <FindField label="Find a past event" placeholder="Find by name, type or year" value={typed} onChange={setTyped} />
          </div>
          <PastEventRows events={found} />
          {finding && found.length === 0 && <p className="text-lead [overflow-wrap:anywhere]">No past event fits “{finding}”.</p>}
          {finding && list.hasNextPage && <p className="mt-6">Only the events loaded so far were searched.</p>}
          <p role="status" className="sr-only">
            {finding && `${found.length} ${found.length === 1 ? "event" : "events"} found`}
          </p>
          <ShowMore list={list}>Show earlier events</ShowMore>
          <CancelledEvents />
        </>
      ) : list.error && !isRedirecting(list.error) ? (
        <Notice
          alert
          title="Your past events did not load"
          actions={
            <Button look="go" busy={list.isFetching && "Loading"} onClick={() => list.refetch()}>Try again</Button>
          }
        >
          <p>Nothing has been lost. {messageFor(list.error)}</p>
        </Notice>
      ) : (
        <LoadingLines label="Loading past events" rows={6} />
      )}
    </>
  );
}
