"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Put this attribute on anything that is not a link but also ends the page, such as signing out. */
export const LEAVES_PAGE = { "data-leaves-page": "" };

// Only the parts used here. TypeScript does not describe the browser's Navigation API yet.
interface TraverseEvent extends Event {
  navigationType: string;
  destination: { key: string; sameDocument: boolean };
}
interface BrowserNavigation extends EventTarget {
  traverseTo: (key: string) => unknown;
}

/**
 * Asks before unsaved changes are lost. Closing the tab gets the browser's own question.
 * Links, signing out and the Back button wait in `asking` until the planner decides.
 */
export function useLeaveWarning(unsaved: boolean) {
  const [leave, setLeave] = useState<(() => void) | null>(null);
  const allowed = useRef(false);

  useEffect(() => {
    if (!unsaved) return;

    /** Holds the way out until it is confirmed, then goes through without asking again. */
    function ask(event: Event, goOn: () => void) {
      event.preventDefault();
      setLeave(() => () => {
        allowed.current = true;
        goOn();
      });
    }

    function onClick(event: MouseEvent) {
      const target = event.target instanceof Element ? event.target : null;
      const control = target?.closest<HTMLElement>("a[href], [data-leaves-page] button");
      if (!control || !leavesThisPage(control, event)) return;
      if (allowed.current) {
        // One press only: signing out can fail, and the changes are then still here.
        allowed.current = false;
        return;
      }
      // Stopped before the link itself hears about the press.
      event.stopPropagation();
      ask(event, () => control.click());
    }

    function onUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
    }

    // Browsers without this API go back without asking. Everything else still asks.
    const navigation = (window as { navigation?: BrowserNavigation }).navigation;
    function onNavigate(event: Event) {
      const { navigationType, destination } = event as TraverseEvent;
      if (navigationType !== "traverse" || !event.cancelable || !destination.sameDocument) return;
      if (allowed.current) {
        allowed.current = false;
        return;
      }
      ask(event, () => navigation?.traverseTo(destination.key));
    }

    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onUnload);
    navigation?.addEventListener("navigate", onNavigate);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onUnload);
      navigation?.removeEventListener("navigate", onNavigate);
    };
  }, [unsaved]);

  const stay = useCallback(() => setLeave(null), []);
  const confirm = useCallback(() => {
    setLeave(null);
    leave?.();
  }, [leave]);
  return { asking: leave !== null, stay, confirm };
}

function leavesThisPage(control: HTMLElement, event: MouseEvent): boolean {
  if (!(control instanceof HTMLAnchorElement)) return true;
  // These open somewhere else and leave this page as it is.
  const newTab = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
  if (newTab || control.target === "_blank" || control.hasAttribute("download")) return false;
  const here = window.location;
  return control.origin + control.pathname + control.search !== here.origin + here.pathname + here.search;
}
