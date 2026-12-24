import { useSyncExternalStore } from "react";

const never = () => () => {};

/** False in the HTML from the server, true as soon as the page can handle a press itself. */
export function useScriptsReady(): boolean {
  return useSyncExternalStore(never, () => true, () => false);
}
