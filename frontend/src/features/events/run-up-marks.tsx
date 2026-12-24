import { DayBlock } from "@/components/day-block";
import { classNames } from "@/lib/class-names";
import { formatDay } from "@/lib/dates";
import { axisPosition, runUp } from "@/lib/run-up";

interface RunUpMarksProps {
  eventDay: string;
  taskDays?: string[];
  /** How many tasks are late. Several can share one day, so taskDays cannot tell. */
  lateCount?: number;
  today: string;
  /** Drawn solid once the event is booked, dotted while it is only pencilled in. */
  booked: boolean;
}

/** The line from today to the event day, with its open tasks. Fills a positioned lane. */
export function RunUpMarks({
  eventDay,
  taskDays = [],
  lateCount = 0,
  today,
  booked,
}: RunUpMarksProps) {
  const { daysAhead, when, showYear, tasks } = runUp(eventDay, taskDays, today);
  const words = `Event on ${formatDay(eventDay, "full")}${when === "past" ? "" : lateWords(lateCount)}`;
  const block = (
    <>
      {/* The drawing says all this by position, which only the eye can follow. */}
      <span className="sr-only">{words}</span>
      <DayBlock aria-hidden day={eventDay} past={when === "past"} showYear={showYear} />
    </>
  );

  if (when === "past") {
    // Ends on its day. On narrow screens there is no room left of today, so it stands alone.
    const right = `${100 - axisPosition(Math.max(daysAhead, -14))}%`;
    return (
      <span
        className="absolute top-1/2 right-(--right) -translate-y-1/2 max-[1000px]:right-auto max-[1000px]:left-0"
        style={{ "--right": right } as React.CSSProperties}
      >
        {block}
      </span>
    );
  }

  const start = axisPosition(0);
  const end = when === "beyond" ? 100 : axisPosition(daysAhead);
  return (
    <>
      <span
        aria-hidden="true"
        data-mark="line"
        className={classNames(
          "absolute top-1/2 -mt-[1.5px] border-t-3",
          booked ? "border-ink" : "border-dotted border-pencil",
        )}
        style={{ left: `${start}%`, width: `${end - start}%` }}
      />
      {tasks.map(({ position, late }) => (
        <span
          key={position}
          aria-hidden="true"
          data-mark={late ? "late-task" : "task"}
          className={classNames(
            "absolute top-1/2 -translate-1/2",
            late ? "size-3 rotate-45 bg-late" : "size-2.5 rounded-full border-2 border-ink bg-page",
          )}
          style={{ left: `${position}%` }}
        />
      ))}
      {/* The block starts on its day, so it never hides the tasks before it. The space before
          it shrinks when the block would not fit, which keeps late dates inside the lane. */}
      <span className="absolute inset-0 flex items-center">
        <span className="min-w-0" style={{ flex: `0 1 ${end}%` }} />
        <span className="flex flex-none items-center bg-page">
          {block}
          {when === "beyond" && (
            <span
              aria-hidden="true"
              data-mark="beyond"
              className="ml-0.5 border-y-[7px] border-l-8 border-y-transparent border-l-plum"
            />
          )}
        </span>
      </span>
    </>
  );
}

function lateWords(count: number): string {
  if (count === 0) return "";
  return count === 1 ? ", 1 task late" : `, ${count} tasks late`;
}
