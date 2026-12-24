import { classNames } from "@/lib/class-names";
import { axisPosition, MONTH_LABEL_ROOM, monthMarks } from "@/lib/run-up";

/** Name, axis and price share one line. On narrow screens the axis moves below the other two. */
export const ROW =
  "grid grid-cols-[330px_minmax(0,1fr)_96px] items-center gap-x-6 " +
  "max-[1000px]:grid-cols-[minmax(0,1fr)_auto]";

/** A row's stretch of the axis. The month lines come from the wall around the rows. */
export const LANE =
  "relative h-full min-h-[76px] bg-(image:--month-lines) max-[1000px]:min-h-11 max-[1000px]:h-auto";

export function TodayLine({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={classNames("absolute top-0 -bottom-px w-0.5 bg-ink", className)}
      style={{ left: `${axisPosition(0)}%` }}
    />
  );
}

/** The names above the axis. Narrow screens have no room for them and use the dates alone. */
export function MonthNames({ today }: { today: string }) {
  return (
    <div
      aria-hidden="true"
      className={classNames(ROW, "h-7 font-narrow text-[1rem] leading-none font-semibold text-pencil max-[1000px]:hidden")}
    >
      <span className="self-start pt-1">Event</span>
      <div className="relative h-full">
        <span className="absolute top-1 pl-1.5 font-bold text-ink" style={{ left: `${axisPosition(0)}%` }}>
          Today
        </span>
        {monthMarks(today)
          .filter(({ daysAhead }) => daysAhead >= MONTH_LABEL_ROOM)
          .map(({ name, daysAhead }) => (
            <span key={name} className="absolute top-1 pl-1.5" style={{ left: `${axisPosition(daysAhead)}%` }}>
              {name}
            </span>
          ))}
      </div>
      <span className="self-start pt-1 text-right">Client price</span>
    </div>
  );
}
