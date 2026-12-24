"use client";

import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "@/components/button";
import { FindField } from "@/components/find-field";
import { Notice } from "@/components/notice";
import { PageHeading } from "@/components/page-heading";
import { TextLink } from "@/components/text-link";
import { ApiError, messageFor } from "@/lib/api-error";
import { formatDay } from "@/lib/dates";
import { isRedirecting } from "@/lib/query";
import { monthLines } from "@/lib/run-up";
import { useToday } from "@/lib/use-today";
import { EventWall } from "./event-wall";
import { NEW_EVENT_PATH } from "./event-queries";
import { MonthNames } from "./lane";
import { Legend } from "./legend";
import { LoadingRows } from "./loading-rows";
import { useOverview } from "./use-overview";

export function EventsScreen() {
  const today = useToday();
  const overview = useOverview(today);
  const events = overview.data?.pages.flatMap((page) => page.items);
  const [finding, setFinding] = useState("");
  const wall = useRef<HTMLDivElement>(null);
  // A failed next page has its own message below the events. Trying a new day again clears its
  // error, but the message stays until the day is here, or the pressed button would vanish.
  const tryingAgain = overview.isPending && overview.errorUpdateCount > 0;
  const outdated =
    tryingAgain || (overview.isError && !overview.isFetchNextPageError && !isRedirecting(overview.error));

  async function refresh() {
    const { isSuccess } = await overview.refetch();
    // The pressed button goes away with its message.
    if (isSuccess) wall.current?.focus({ preventScroll: true });
  }

  if (today && events?.length === 0 && !overview.hasNextPage) return <NoEvents />;
  if (!events && outdated) {
    return <LoadingFailed error={overview.error} onRetry={() => overview.refetch()} />;
  }
  return (
    <>
      <PageHeading action={<TextLink look="alt" href={NEW_EVENT_PATH}>New event</TextLink>}>
        Events{" "}
        <span className="ml-2 text-lead font-medium whitespace-nowrap text-pencil max-narrow:ml-0 max-narrow:block">
          {/* Holds the line until the browser knows the date, so the page does not jump. */}
          {today ? formatDay(today, "weekday") : "\u00a0"}
        </span>
      </PageHeading>
      {events && outdated && (
        <div className="flex flex-wrap items-center gap-x-4">
          <p role="status">Your events could not be refreshed, so some may be out of date.</p>
          <Button look="plain" busy={overview.isFetching && "Loading"} onClick={refresh}>Try again</Button>
        </div>
      )}
      {today && (
        <div
          ref={wall}
          tabIndex={-1}
          className="outline-none"
          style={{ "--month-lines": monthLines(today) } as CSSProperties}
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <FindField
              label="Find an event"
              placeholder="Find by name, client or stage"
              value={finding}
              onChange={setFinding}
            />
            <Legend />
          </div>
          <MonthNames today={today} />
          {events ? (
            <EventWall
              events={events}
              pageCount={overview.data?.pages.length ?? 0}
              today={today}
              finding={finding.trim()}
              hasMore={overview.hasNextPage}
              loadingMore={overview.isFetchingNextPage}
              moreError={overview.isFetchNextPageError ? overview.error : null}
              onShowMore={() => overview.fetchNextPage()}
            />
          ) : (
            <LoadingRows />
          )}
        </div>
      )}
    </>
  );
}

function WholePage({ children }: { children: ReactNode }) {
  return <div className="py-s7">{children}</div>;
}

function NoEvents() {
  return (
    <WholePage>
      <Notice
        level={1}
        title="Which day comes first?"
        actions={
          <>
            <TextLink look="go" href={NEW_EVENT_PATH}>Add an event</TextLink>
            <TextLink look="alt" href="/past-events">Add past events</TextLink>
          </>
        }
      >
        <p>Add an event, or bring in past events so your prices have something to go on.</p>
      </Notice>
    </WholePage>
  );
}

function LoadingFailed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  // The API refuses only one thing about this request: a date that cannot be today anywhere.
  const wrongClock = error instanceof ApiError && error.status === 422;
  return (
    <WholePage>
      <Notice
        alert
        level={1}
        title="Events did not load"
        actions={<Button look="go" onClick={onRetry}>Try again</Button>}
      >
        <p>
          Nothing has been lost.{" "}
          {wrongClock
            ? "The date on this device looks wrong. Correct it, then try again."
            : messageFor(error)}
        </p>
      </Notice>
    </WholePage>
  );
}
