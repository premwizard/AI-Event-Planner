"use client";

import { useSyncExternalStore } from "react";

const HASH = "#complete";

// The last answer is kept, because "Skip to content" changes the address to #main. That must
// not close a half-filled form.
let open = false;

function readAddress(): boolean {
  const { hash } = window.location;
  if (hash === HASH) open = true;
  else if (hash === "") open = false;
  return open;
}

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  // Back and forward change the address without a hashchange in some browsers.
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
    open = false;
  };
}

/** Whether the completion form is open. Its address can be linked to from the events screen. */
export function useCompleting(): [boolean, () => void] {
  return [useSyncExternalStore(subscribe, readAddress, () => false), close];
}

function close() {
  const { pathname, search } = window.location;
  window.history.replaceState(window.history.state, "", pathname + search);
  // Replacing the address is silent, so the page is told here.
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}
