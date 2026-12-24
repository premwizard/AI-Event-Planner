"use client";

import { useEffect, useRef } from "react";
import { failureText } from "@/lib/api-error";
import { classNames } from "@/lib/class-names";
import { formatDay } from "@/lib/dates";
import { STAGE_NAMES } from "@/lib/event-names";
import { isRedirecting } from "@/lib/query";
import { lineLook } from "./line";
import type { Entry } from "./task-list";
import { useTickTask } from "./task-queries";

type TaskEntry = Extract<Entry, { kind: "task" }>;

const CHECKBOX =
  "grid size-5 shrink-0 appearance-none place-items-center rounded-corner border-2 border-ink bg-page checked:bg-ink " +
  "after:hidden after:h-2.5 after:w-[5px] after:-translate-y-px after:rotate-45 after:border-r-2 after:border-b-2 after:border-page checked:after:block";

interface TaskRowProps {
  entry: TaskEntry;
  onEdit: () => void;
  /** Set when the row has just replaced its editor, so keyboard focus is not lost. */
  focused: boolean;
}

/** The box ticks the task. Its words open it for editing. */
export function TaskRow({ entry, onEdit, focused }: TaskRowProps) {
  const { task, behind } = entry;
  const tick = useTickTask(task);
  const title = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focused) title.current?.focus();
  }, [focused]);

  return (
    <li className={lineLook(behind)}>
      <RowMargin entry={entry} />
      <div className="flex">
        {/* The padding makes the box as easy to hit as any other control. */}
        <label className="relative -ml-3 flex cursor-pointer items-center self-stretch px-3">
          <input
            type="checkbox"
            aria-label={task.title}
            checked={task.done}
            onChange={(event) => tick.mutate(event.target.checked)}
            className={classNames(CHECKBOX, "cursor-pointer")}
          />
        </label>
        <button
          ref={title}
          type="button"
          onClick={onEdit}
          className="min-h-12 min-w-0 flex-1 py-2.5 pl-1 text-left leading-[1.3] hover:text-plum"
        >
          <TaskWords entry={entry} />
          <span className="sr-only">, edit</span>
        </button>
      </div>
      {tick.isError && !isRedirecting(tick.error) && (
        <p role="alert" className="col-start-2 pb-2 pl-9 font-bold text-late">
          {failureText("Not saved.", tick.error)}
        </p>
      )}
    </li>
  );
}

/** A task of a closed event: a record, with nothing to press. */
export function ClosedTaskRow({ entry }: { entry: TaskEntry }) {
  return (
    <li className={lineLook(true)}>
      <RowMargin entry={entry} />
      <div className="flex min-h-12 items-center gap-4 py-2.5 leading-[1.3]">
        <span
          aria-hidden="true"
          className={classNames(
            "relative size-5 shrink-0 rounded-corner border-2 border-pencil",
            entry.task.done ? "bg-pencil" : "bg-page",
          )}
        />
        <span className="min-w-0">
          <TaskWords entry={entry} />
          <span className="sr-only">{entry.task.done ? ", done" : ", not done"}</span>
        </span>
      </div>
    </li>
  );
}

function TaskWords({ entry: { task, daysLate } }: { entry: TaskEntry }) {
  return (
    <>
      <span className={classNames("[overflow-wrap:anywhere]", task.done && "text-pencil line-through")}>
        {task.title}
      </span>
      {daysLate > 0 && (
        <>
          , <b className="text-late">{daysLate === 1 ? "1 day late" : `${daysLate} days late`}</b>
        </>
      )}
    </>
  );
}

/** The deadline, or the stage above the undated tasks that belong to it. */
function RowMargin({ entry: { task, daysLate, opensStage } }: { entry: TaskEntry }) {
  const look = "pt-3.5 font-narrow text-[1.0625rem] leading-[1.2] font-bold whitespace-nowrap";
  if (task.due_date) {
    const colour = daysLate > 0 ? "text-late" : task.done && "text-pencil";
    return <time dateTime={task.due_date} className={classNames(look, colour)}>{formatDay(task.due_date)}</time>;
  }
  return <span className={classNames(look, "text-pencil")}>{opensStage && STAGE_NAMES[task.stage]}</span>;
}
