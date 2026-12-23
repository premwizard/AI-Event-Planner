import { classNames } from "@/lib/class-names";

/** Every row shares two columns, so the line runs unbroken from the first task to the event day. */
export const ROW = "relative grid grid-cols-[76px_minmax(0,1fr)]";

/** The run-up line itself: solid behind today, dotted ahead. It passes under the checkboxes. */
export function lineLook(behind: boolean): string {
  return classNames(
    ROW,
    "before:absolute before:inset-y-0 before:left-[85px] before:border-l-2",
    behind ? "before:border-ink" : "before:border-dotted before:border-pencil",
  );
}
