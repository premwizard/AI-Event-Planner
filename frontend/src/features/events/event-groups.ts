import type { Schemas } from "@/lib/api";
import { EVENT_TYPE_NAMES, STAGE_NAMES } from "@/lib/event-names";
import { matchesWords } from "@/lib/find";
import { daysUntil, formatDay, parseDay } from "@/lib/dates";
import { completePath, eventPath, pricePath } from "./event-queries";

export type OverviewItem = Schemas["OverviewItem"];

export interface EventGroups {
  needsYou: OverviewItem[];
  onTrack: OverviewItem[];
}

/**
 * Splits the loaded events in two, keeping the API's order: nearest date first. Events that are
 * over go last in "Needs you", because an event still to come is more urgent than bookkeeping.
 */
export function groupEvents(events: OverviewItem[], today: string): EventGroups {
  // An event moved to a later date between two page loads can arrive twice.
  const unique = [...new Map(events.map((event) => [event.id, event])).values()];
  const needing = unique.filter((event) => event.needs_attention);
  return {
    needsYou: [
      ...needing.filter((event) => !isOver(event, today)),
      ...needing.filter((event) => isOver(event, today)),
    ],
    onTrack: unique.filter((event) => !event.needs_attention),
  };
}

/** The events that fit what was typed in the find field. */
export function findEvents(events: OverviewItem[], typed: string): OverviewItem[] {
  return events.filter(({ name, client_name, stage, event_type }) =>
    matchesWords(typed, [name, client_name, STAGE_NAMES[stage], EVENT_TYPE_NAMES[event_type]]),
  );
}

export function isOver(event: OverviewItem, today: string): boolean {
  return daysUntil(event.event_date, today) < 0;
}

export interface NextAction {
  label: string;
  href: string;
}

/** Where the one filled button leads: the step that moves this event on. */
export function nextAction(event: OverviewItem, today: string): NextAction {
  if (isOver(event, today)) {
    return { label: "Enter what it really cost", href: completePath(event.id) };
  }
  // In this stage the client is waiting for a price.
  if (event.stage === "quoted" && event.latest_quote_total === null) {
    return { label: "Build the price", href: pricePath(event.id) };
  }
  return { label: "Open the event", href: eventPath(event.id) };
}

export interface DueText {
  text: string;
  late: boolean;
}

/** "2 days late", "today", "tomorrow" or "9 Jan". */
export function describeDue(day: string, today: string): DueText {
  const days = daysUntil(day, today);
  if (days < 0) return { text: days === -1 ? "1 day late" : `${-days} days late`, late: true };
  if (days === 0) return { text: "today", late: false };
  if (days === 1) return { text: "tomorrow", late: false };
  const { year } = parseDay(day);
  // The next few months are clear without a year. Further away, another year must be named.
  const farAway = days > 180 && year !== parseDay(today).year;
  return { text: farAway ? `${formatDay(day)} ${year}` : formatDay(day), late: false };
}
