import { classNames } from "@/lib/class-names";
import { formatDay, parseDay } from "@/lib/dates";

interface DayBlockProps {
  /** The event date as the API sends it, such as "2027-04-17". */
  day: string;
  /** Outlined instead of filled once the day is over. */
  past?: boolean;
  /** For a day far enough away that its year is not obvious. */
  showYear?: boolean;
  size?: "small" | "large";
  /** For a day that nearby text already tells a screen reader. */
  "aria-hidden"?: true;
}

export function DayBlock({
  day,
  past = false,
  showYear = false,
  size = "small",
  "aria-hidden": hidden,
}: DayBlockProps) {
  return (
    <time
      dateTime={day}
      aria-hidden={hidden}
      className={classNames(
        "inline-block rounded-corner border-2 font-narrow leading-none font-bold whitespace-nowrap",
        size === "small" && "px-[7px] pt-[3px] pb-1 text-[1rem]",
        size === "large" && "px-3 py-2.5 text-[2.25rem] max-narrow:px-2 max-narrow:py-2 max-narrow:text-[1.5rem]",
        past ? "border-ink bg-page" : "border-plum bg-plum text-on-plum",
      )}
    >
      {formatDay(day)}
      {showYear && ` ${parseDay(day).year}`}
    </time>
  );
}
