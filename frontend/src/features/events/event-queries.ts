/**
 * The cache keys for everything about events. After any change to an event, its tasks or its
 * quotes, invalidate `eventKeys.all`: the events screen shows a little of each.
 */
export const eventKeys = {
  all: ["events"] as const,
  overview: (today: string | null) => [...eventKeys.all, "overview", today] as const,
  one: (eventId: string) => [...eventKeys.all, "one", eventId] as const,
  price: (eventId: string) => [...eventKeys.all, "price", eventId] as const,
  tasks: (eventId: string) => [...eventKeys.all, "tasks", eventId] as const,
};

export function eventPath(eventId: string): string {
  return `/events/${eventId}`;
}

/** Opens the event with its completion form, which asks for the real costs. */
export function completePath(eventId: string): string {
  return `${eventPath(eventId)}#complete`;
}

export function pricePath(eventId: string): string {
  return `${eventPath(eventId)}/price`;
}

export const NEW_EVENT_PATH = "/events/new";
