"use client";

import { useSyncExternalStore } from "react";
import { todayIso } from "./dates";

const never = () => () => {};

/**
 * Today on the planner's calendar, or null while the server draws the page: the server may be
 * in another time zone, and guessing would show the wrong day for a moment.
 */
export function useToday(): string | null {
  return useSyncExternalStore(never, todayIso, () => null);
}
