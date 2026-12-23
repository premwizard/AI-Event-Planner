/** What the add and edit forms check before asking the API. */

import { FIRST_DAY, LAST_DAY } from "@/features/events/event-details";

export const TITLE_LIMIT = 200;

/**
 * A half-typed date reads as empty, which would silently remove the deadline. Only the
 * field itself knows the difference.
 */
export function dateProblem(field: HTMLInputElement): string | undefined {
  if (field.validity.badInput) return "Enter the whole date, or clear it";
  if (field.value && (field.value < FIRST_DAY || field.value > LAST_DAY)) return "Check the year";
  return undefined;
}
