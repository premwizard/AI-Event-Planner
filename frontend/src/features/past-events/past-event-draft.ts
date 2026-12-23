import { isUsableDay, readGuests } from "@/features/events/event-details";
import { CATEGORIES, type Category, type EventType } from "@/lib/event-names";
import { parseMoneyInput } from "@/lib/money";
import type { PastEvent, PastEventBody } from "./past-event-api";

export interface PastEventDraft {
  name: string;
  event_type: EventType | "";
  event_date: string;
  guest_count: string;
  charged: string;
  costs: Record<Category, string>;
}

/** "costs" is a problem with the costs together. The others belong to one field. */
export type PastEventField = "name" | "event_type" | "event_date" | "guest_count" | "charged" | "costs" | Category;
export type PastEventProblems = Partial<Record<PastEventField, string>>;

export const AMOUNT_HELP = "Enter an amount like 4,800";

export function pastEventDraft(event: PastEvent | undefined, format: (amount: string) => string): PastEventDraft {
  const written = (amount: string | null | undefined) => (amount ? format(amount) : "");
  const costs = CATEGORIES.map((category) => [category, written(event?.costs[category])]);
  return {
    name: event?.name ?? "",
    event_type: event?.event_type ?? "",
    event_date: event?.event_date ?? "",
    guest_count: event ? String(event.guest_count) : "",
    charged: written(event?.charged_amount),
    costs: Object.fromEntries(costs) as Record<Category, string>,
  };
}

export function checkPastEvent(
  draft: PastEventDraft,
  today: string | null,
): { body?: PastEventBody; problems: PastEventProblems } {
  const problems: PastEventProblems = {};
  const name = draft.name.trim();
  const guests = readGuests(draft.guest_count);
  const charged = parseMoneyInput(draft.charged);

  if (!name) problems.name = "Enter the event name";
  if (!draft.event_type) problems.event_type = "Choose the type of event";
  if (!draft.event_date) problems.event_date = "Enter the event date";
  else if (!isUsableDay(draft.event_date)) problems.event_date = "Check the year";
  else if (today && draft.event_date > today) problems.event_date = "This day has not come yet";
  if (guests === null) problems.guest_count = "Enter a number of guests, such as 120";
  if (draft.charged.trim() && charged === null) problems.charged = AMOUNT_HELP;

  const costs: Record<string, string> = {};
  for (const category of CATEGORIES) {
    const text = draft.costs[category];
    if (!text.trim()) continue;
    const amount = parseMoneyInput(text);
    if (amount === null) problems[category] = AMOUNT_HELP;
    else costs[category] = amount;
  }
  const anyCost = CATEGORIES.some((category) => draft.costs[category].trim());
  if (!anyCost) problems.costs = "Enter at least one cost";

  if (!draft.event_type || guests === null || Object.keys(problems).length > 0) return { problems };
  return {
    body: {
      name,
      event_type: draft.event_type,
      event_date: draft.event_date,
      guest_count: guests,
      charged_amount: charged,
      costs,
    },
    problems,
  };
}
