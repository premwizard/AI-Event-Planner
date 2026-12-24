"use client";

import { Button } from "@/components/button";
import { LoadingLines } from "@/components/loading-lines";
import { Notice } from "@/components/notice";
import { PageHeading } from "@/components/page-heading";
import { TextLink } from "@/components/text-link";
import { messageFor } from "@/lib/api-error";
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
            <TextLink href={ADD_PATH} look="alt">Add</TextLink>
            <TextLink href={IMPORT_PATH} look="alt">Import</TextLink>
          </span>
        }
      >
        Past events
      </PageHeading>
      {events ? (
        <>
          <PastEventRows events={events} />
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
