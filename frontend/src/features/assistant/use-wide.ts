import { useSyncExternalStore } from "react";

/** The `aside` breakpoint in theme.css. */
const WIDE = "(min-width: 1101px)";

// Missing only outside browsers, for example in tests.
const query = () => (typeof window.matchMedia === "function" ? window.matchMedia(WIDE) : null);

/** True when the assistant fits beside the work. */
export function useWide(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = query();
      media?.addEventListener("change", changed);
      return () => media?.removeEventListener("change", changed);
    },
    () => query()?.matches ?? true,
    () => true,
  );
}
