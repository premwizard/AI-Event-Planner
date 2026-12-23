/** The time axis all events are drawn on, so dates that clash can be seen to clash. */

import { daysUntil, formatDay, parseDay } from "./dates";

const DAYS_BACK = 14;
const DAYS_AHEAD = 172;

/** Closer to today than this, a month's name would run into the word "Today". */
export const MONTH_LABEL_ROOM = 18;

/** How far along the axis a day sits, as a percentage. 0 days ahead is today. */
export function axisPosition(daysAhead: number): number {
  return ((daysAhead + DAYS_BACK) / (DAYS_BACK + DAYS_AHEAD)) * 100;
}

export interface MonthMark {
  name: string;
  daysAhead: number;
}

/** The first of every month between today and the end of the axis. */
export function monthMarks(today: string): MonthMark[] {
  let { year, month } = parseDay(today);
  const marks: MonthMark[] = [];
  for (;;) {
    month = month === 12 ? 1 : month + 1;
    if (month === 1) year += 1;
    const first = `${year}-${String(month).padStart(2, "0")}-01`;
    const daysAhead = daysUntil(first, today);
    if (daysAhead > DAYS_AHEAD) return marks;
    marks.push({ name: formatDay(first).slice(2), daysAhead });
  }
}

export interface RunUp {
  daysAhead: number;
  /** ahead includes today. beyond: later than the axis reaches. */
  when: "past" | "ahead" | "beyond";
  /** Without its place on the axis to go by, a day in another year has to name the year. */
  showYear: boolean;
  /** Open tasks by their place on the axis, as percentages. */
  tasks: { position: number; late: boolean }[];
}

/** Where an event and its open tasks sit on the axis. */
export function runUp(eventDay: string, taskDays: string[], today: string): RunUp {
  const daysAhead = daysUntil(eventDay, today);
  const when = daysAhead < 0 ? "past" : daysAhead > DAYS_AHEAD ? "beyond" : "ahead";
  const offAxis = when === "beyond" || daysAhead < -DAYS_BACK;
  return {
    daysAhead,
    when,
    showYear: offAxis && parseDay(eventDay).year !== parseDay(today).year,
    // Once the day is over, only its costs are still asked for.
    tasks: when === "past" ? [] : taskMarks(taskDays, today),
  };
}

function taskMarks(taskDays: string[], today: string): RunUp["tasks"] {
  const days = taskDays
    .map((day) => daysUntil(day, today))
    .filter((days) => days <= DAYS_AHEAD)
    // Older than the axis reaches is still late, so it waits at the edge.
    .map((days) => Math.max(days, -DAYS_BACK));
  return [...new Set(days)].map((day) => ({ position: axisPosition(day), late: day < 0 }));
}

/** A thin line at the start of each month, as a CSS background for a lane of the axis. */
export function monthLines(today: string): string {
  const stops = monthMarks(today).map(({ daysAhead }) => {
    const start = `${axisPosition(daysAhead).toFixed(3)}%`;
    const end = `calc(${start} + 1px)`;
    return `transparent ${start}, var(--rule) ${start}, var(--rule) ${end}, transparent ${end}`;
  });
  return `linear-gradient(to right, ${stops.join(", ")})`;
}
