"use client";

import { useSyncExternalStore } from "react";
import { todayIso } from "./dates";

/**
 * Today on the planner's calendar, or null while the server draws the page: the server may be
 * in another time zone, and guessing would show the wrong day for a moment. A screen left open
 * moves on to the new day by itself.
 */
export function useToday(): string | null {
  return useSyncExternalStore(onNewDay, todayIso, () => null);
}

/** `check` only leads to a new render when the day really is another one. */
function onNewDay(check: () => void): () => void {
  let timer = setTimeout(atMidnight, msToMidnight());
  function atMidnight() {
    check();
    timer = setTimeout(atMidnight, msToMidnight());
  }
  // Timers stand still while a computer sleeps, so coming back to the page checks as well.
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", check);
  return () => {
    clearTimeout(timer);
    window.removeEventListener("focus", check);
    document.removeEventListener("visibilitychange", check);
  };
}

function msToMidnight(): number {
  const now = new Date();
  // Built from the calendar, because a day can have 23 or 25 hours.
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return midnight.getTime() - now.getTime();
}
