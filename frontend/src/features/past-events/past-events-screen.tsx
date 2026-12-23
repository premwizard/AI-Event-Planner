"use client";

import { Button } from "@/components/button";
import { LoadingLines } from "@/components/loading-lines";
import { Notice } from "@/components/notice";
import { PageHeading } from "@/components/page-heading";
import { TextLink } from "@/components/text-link";
import { messageFor } from "@/lib/api-error";
import { isRedirecting } from "@/lib/query";
import { PAST_EVENTS_PATH, usePastEvents } from "./past-event-api";
import { PastEventRows } from "./past-event-rows";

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
          {list.hasNextPage && (
            <div className="mt-6">
              <Button busy={list.isFetchingNextPage && "Loading"} onClick={() => list.fetchNextPage()}>
                Show earlier events
              </Button>
              {list.isFetchNextPageError && !isRedirecting(list.error) && (
                <p role="alert" className="mt-2 font-bold text-late">{messageFor(list.error)}</p>
              )}
            </div>
          )}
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
