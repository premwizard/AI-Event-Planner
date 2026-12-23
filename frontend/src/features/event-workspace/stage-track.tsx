import { classNames } from "@/lib/class-names";
import { ACTIVE_STAGES, STAGE_NAMES, type Stage } from "@/lib/event-names";

const STOPS: Stage[] = [...ACTIVE_STAGES, "completed"];

/** Ink behind the current stage, pencil ahead. */
export function StageTrack({ stage }: { stage: Stage }) {
  const current = STOPS.indexOf(stage);
  return (
    <ol
      aria-label="Stage"
      className="mt-6 grid grid-cols-[repeat(5,1fr)_auto] max-narrow:grid-cols-[repeat(5,1fr)_14px]"
    >
      {STOPS.map((stop, index) => (
        <li
          key={stop}
          aria-current={index === current ? "step" : undefined}
          className={classNames(
            "relative pt-[22px] whitespace-nowrap",
            index < current && "text-ink",
            index === current && "font-bold text-ink",
            index > current && "text-pencil",
            // No room for six names on a phone. Screen readers still hear them all.
            hiddenOnPhone(index, current) ? "max-narrow:text-[0px]" : "max-narrow:text-small",
          )}
        >
          {index < STOPS.length - 1 && (
            <span
              aria-hidden="true"
              className={classNames(
                "absolute inset-x-0 top-[7px] border-t-3",
                index < current ? "border-ink" : "border-dotted border-pencil",
              )}
            />
          )}
          <span aria-hidden="true" className={classNames("absolute left-0 rounded-full", stopLook(index, current))} />
          {/* The last stop is at the edge, so its name runs back from it. */}
          <span className={classNames(stop === "completed" && "max-narrow:float-right")}>{STAGE_NAMES[stop]}</span>
        </li>
      ))}
    </ol>
  );
}

/** Passed, current and next are named. Beside the last two there is room for only one. */
function hiddenOnPhone(index: number, current: number): boolean {
  const last = STOPS.length - 1;
  if (index === last) return current !== last;
  return index > current + 1 || (current === last && index === last - 1);
}

function stopLook(index: number, current: number): string {
  if (index === current) return "-top-px size-[18px] border-5 border-plum bg-page";
  const base = "top-0.5 size-3 border-2 ";
  return base + (index < current ? "border-ink bg-ink" : "border-pencil bg-page");
}
