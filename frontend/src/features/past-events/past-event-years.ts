import { parseDay } from "@/lib/dates";
import type { PastEvent } from "./past-event-api";

export interface YearGroup {
  year: number;
  events: PastEvent[];
}

/** Newest first. The API's list already is; the rows of an imported file can be in any order. */
export function byYear(events: PastEvent[]): YearGroup[] {
  const groups: YearGroup[] = [];
  const newestFirst = [...events].sort((a, b) => (a.event_date < b.event_date ? 1 : a.event_date > b.event_date ? -1 : 0));
  for (const event of newestFirst) {
    const { year } = parseDay(event.event_date);
    const group = groups.at(-1);
    if (group?.year === year) group.events.push(event);
    else groups.push({ year, events: [event] });
  }
  return groups;
}
