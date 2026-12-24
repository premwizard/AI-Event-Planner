"use client";

import Link from "next/link";
import { Figure } from "@/components/figure";
import { TextLink } from "@/components/text-link";
import { classNames } from "@/lib/class-names";
import { isBooked, STAGE_NAMES } from "@/lib/event-names";
import { useMoney } from "@/lib/use-money";
import { describeDue, isOver, nextAction, type OverviewItem } from "./event-groups";
import { eventPath, pricePath } from "./event-queries";
import { LANE, ROW, TodayLine } from "./lane";
import { RunUpMarks } from "./run-up-marks";

/** Pressing anywhere in the row opens the event. The row's other links lie above it. */
const WHOLE_ROW = "after:absolute after:inset-0 after:z-1";
const ABOVE_ROW = "relative z-2";

interface EventRowProps {
  event: OverviewItem;
  today: string;
  /** The first event that needs the planner gets the filled button. */
  mostUrgent?: boolean;
}

export function EventRow({ event, today, mostUrgent = false }: EventRowProps) {
  const over = isOver(event, today);
  const booked = isBooked(event.stage);
  const { format } = useMoney();
  const guests = `${format(String(event.guest_count))} ${event.guest_count === 1 ? "guest" : "guests"}`;

  return (
    <li className={classNames(ROW, "group relative border-t border-rule first:border-t-2 first:border-ink")}>
      {/* The outlined day of a finished event reaches into this column. */}
      <div className={classNames("min-w-0 py-3", over && "min-[1001px]:pr-14")}>
        <h3 className="mr-2 inline-block font-narrow text-[1.375rem] leading-[1.15] font-bold [overflow-wrap:anywhere]">
          <Link href={eventPath(event.id)} data-event={event.id} className={`${WHOLE_ROW} group-hover:text-plum hover:underline`}>
            {event.name}
          </Link>
        </h3>
        <span className="text-small whitespace-nowrap text-pencil max-[1000px]:block">
          {STAGE_NAMES[event.stage]}, {guests}
        </span>
        <NextStep event={event} today={today} mostUrgent={mostUrgent} />
      </div>

      <div
        className={classNames(
          LANE,
          "max-[1000px]:col-span-full max-[1000px]:row-start-2 max-[1000px]:mb-2",
          over && "max-[1000px]:min-h-9 max-[1000px]:bg-none",
        )}
      >
        <TodayLine className={over ? "max-[1000px]:hidden" : undefined} />
        <RunUpMarks
          eventDay={event.event_date}
          taskDays={event.open_task_dates}
          lateCount={event.late_count}
          today={today}
          booked={booked}
        />
      </div>

      <div className="relative justify-self-end bg-page text-right max-[1000px]:self-start max-[1000px]:pt-3 max-[1000px]:text-lead">
        <Price event={event} booked={booked} />
      </div>
    </li>
  );
}

function Price({ event, booked }: { event: OverviewItem; booked: boolean }) {
  if (event.latest_quote_total !== null) {
    return <Figure value={event.latest_quote_total} certainty={booked ? "ink" : "pencil"} />;
  }
  return (
    <TextLink
      href={pricePath(event.id)}
      aria-label={`Build price for ${event.name}`}
      className={`${ABOVE_ROW} text-body whitespace-nowrap`}
    >
      Build price
    </TextLink>
  );
}

function NextStep({ event, today, mostUrgent = false }: EventRowProps) {
  const action = nextAction(event, today);
  const task = event.next_task;
  const over = isOver(event, today);
  const due = task?.due_date ? describeDue(task.due_date, today) : null;
  // The task is a link where it waits for the planner, unless the button already leads there.
  const linked = event.needs_attention && !mostUrgent;

  return (
    <>
      {over && !mostUrgent && (
        <p className="mt-0.5"><TextLink href={action.href} className={ABOVE_ROW}>{action.label}</TextLink></p>
      )}
      {!over && task && (
        <p className="mt-0.5 [overflow-wrap:anywhere]">
          {linked ? <TextLink href={eventPath(event.id)} className={ABOVE_ROW}>{task.title}</TextLink> : task.title}
          {due && ", "}
          {due && <span className={classNames("whitespace-nowrap", due.late && "font-bold text-late")}>{due.text}</span>}
        </p>
      )}
      {mostUrgent && (
        <TextLink look="go" href={action.href} className={`${ABOVE_ROW} mt-2`}>{action.label}</TextLink>
      )}
    </>
  );
}
