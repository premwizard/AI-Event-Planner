import type { Schemas } from "@/lib/api";
import type { Category, EventType } from "@/lib/event-names";

export type EventDetails = Schemas["EventCreate"];

/** The form as typed. Text stays text until it is checked. */
export interface EventDraft {
  name: string;
  client_name: string;
  event_type: EventType | "";
  event_date: string;
  guest_count: string;
  needed_categories: Category[];
}

export type EventField = keyof EventDetails;
export type EventProblems = Partial<Record<EventField, string>>;

/** Also the order of the fields on screen, so focus goes to the first problem. */
export const EVENT_FIELDS: EventField[] = [
  "name",
  "client_name",
  "event_type",
  "event_date",
  "guest_count",
  "needed_categories",
];

// The limits of the API. Checking here saves a planner the round trip.
export const NAME_LIMIT = 200;
export const FIRST_DAY = "2000-01-01";
export const LAST_DAY = "2100-12-31";
const GUEST_LIMIT = 1_000_000;

export function draftFrom(details: Partial<EventDetails> = {}): EventDraft {
  return {
    name: details.name ?? "",
    client_name: details.client_name ?? "",
    event_type: details.event_type ?? "",
    event_date: details.event_date ?? "",
    guest_count: details.guest_count === undefined ? "" : String(details.guest_count),
    needed_categories: details.needed_categories ?? [],
  };
}

/** Whether leaving now would lose something. */
export function isFilledIn(draft: EventDraft): boolean {
  return Object.values(draft).some((value) => value.length > 0);
}

/**
 * Only what differs from what the form started with. Sending the rest as well would undo a
 * change made in another tab meanwhile.
 */
export function changesFrom(start: Partial<EventDetails>, details: EventDetails): Partial<EventDetails> {
  const changed = EVENT_FIELDS.filter((field) => asText(start[field]) !== asText(details[field]));
  return Object.fromEntries(changed.map((field) => [field, details[field]]));
}

/** The order in which categories were ticked means nothing. */
function asText(value: EventDetails[EventField] | undefined): string {
  return Array.isArray(value) ? [...value].sort().join() : String(value);
}

/** Accepts "120" and "1,200". Returns null for anything that is not a whole number of guests. */
export function readGuests(text: string): number | null {
  const plain = text.trim();
  if (!/^\d+$|^\d{1,3}(,\d{2,3})*,\d{3}$/.test(plain)) return null;
  const guests = Number(plain.replaceAll(",", ""));
  return guests >= 1 && guests <= GUEST_LIMIT ? guests : null;
}

/** A day the API accepts. The browser's date field gives "" for a half-typed one. */
export function isUsableDay(day: string): boolean {
  return day.length === FIRST_DAY.length && day >= FIRST_DAY && day <= LAST_DAY;
}

/** The details ready to send, or what is wrong with each field. */
export function checkDraft(draft: EventDraft): { details?: EventDetails; problems: EventProblems } {
  const problems: EventProblems = {};
  const name = draft.name.trim();
  const clientName = draft.client_name.trim();
  const guests = readGuests(draft.guest_count);

  if (!name) problems.name = "Enter a name for the event";
  if (!clientName) problems.client_name = "Enter who the event is for";
  if (!draft.event_type) problems.event_type = "Choose the type of event";
  if (!draft.event_date) problems.event_date = "Enter the event date";
  else if (!isUsableDay(draft.event_date)) problems.event_date = "Check the year";
  if (guests === null) problems.guest_count = "Enter a number of guests, such as 120";
  if (draft.needed_categories.length === 0) problems.needed_categories = "Choose at least one";

  if (!draft.event_type || guests === null || Object.keys(problems).length > 0) return { problems };
  const details = {
    ...draft,
    name,
    client_name: clientName,
    event_type: draft.event_type,
    guest_count: guests,
  };
  return { details, problems };
}
