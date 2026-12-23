import { draftKey } from "@/lib/session";
import type { Draft } from "./price-draft";

/**
 * Unsaved prices, kept in this browser tab so that an expired login loses nothing. draftKey
 * separates people on one computer, and signing out on purpose clears everything under it.
 */
const keyFor = (userId: string, eventId: string) => draftKey(userId, `price:${eventId}`);

export function loadDraft(userId: string, eventId: string): Draft | null {
  try {
    const draft: unknown = JSON.parse(sessionStorage.getItem(keyFor(userId, eventId)) ?? "null");
    return isDraft(draft) ? draft : null;
  } catch {
    // Storage can be blocked or hold something broken. The screen works without it.
    return null;
  }
}

export function keepDraft(userId: string, eventId: string, draft: Draft | null): void {
  try {
    if (draft) sessionStorage.setItem(keyFor(userId, eventId), JSON.stringify(draft));
    else sessionStorage.removeItem(keyFor(userId, eventId));
  } catch {
    // The numbers are still on screen. They only would not survive a reload.
  }
}

function isDraft(value: unknown): value is Draft {
  const { base, choices } = (value ?? {}) as Partial<Draft>;
  return (
    typeof base === "string" &&
    ["markup", "flat_fee", "percent_fee"].includes(choices?.kind ?? "") &&
    typeof choices?.charge === "string" &&
    typeof choices.amounts === "object" &&
    choices.amounts !== null &&
    Object.values(choices.amounts).every((text) => typeof text === "string")
  );
}
