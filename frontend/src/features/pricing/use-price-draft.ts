import { useRef, useState } from "react";
import { useMoney } from "@/lib/use-money";
import { keepDraft, loadDraft } from "./draft-storage";
import { resolveDraft, savedKey, type Choices, type Draft } from "./price-draft";
import type { PriceOut } from "./pricing-queries";

/** The planner's unsaved choices, kept in this tab on every keystroke. */
export function usePriceDraft(userId: string, eventId: string, saved: PriceOut) {
  const { format } = useMoney();
  const [draft, setDraft] = useState(() => loadDraft(userId, eventId));
  const [discarded, setDiscarded] = useState<Draft | null>(null);
  // Saving takes a moment, and the planner can type meanwhile. This is always the newest draft.
  const newest = useRef(draft);
  const resolved = resolveDraft(draft, saved, format);

  function store(next: Draft | null) {
    newest.current = next;
    setDraft(next);
    keepDraft(userId, eventId, next);
  }

  function change(changes: Partial<Choices>) {
    // Until something differs, the draft belongs to whatever is saved now.
    const base = draft && resolved.dirty ? draft.base : savedKey(saved);
    store({ base, choices: { ...resolved.choices, ...changes } });
    setDiscarded(null);
  }

  /** Keeps the planner's choices, now on top of this saved price. */
  function rebase(price: PriceOut) {
    if (newest.current) store({ ...newest.current, base: savedKey(price) });
  }

  return {
    ...resolved,
    base: resolved.dirty && draft ? draft.base : savedKey(saved),
    canBringBack: discarded !== null,
    change,
    rebase,
    /** After a save. Anything typed since the request was sent is still unsaved. */
    settle(price: PriceOut) {
      const kept = newest.current && { ...newest.current, base: savedKey(price) };
      store(kept && resolveDraft(kept, price, format).dirty ? kept : null);
    },
    discard() {
      setDiscarded(draft);
      store(null);
    },
    bringBack() {
      if (discarded) store({ ...discarded, base: savedKey(saved) });
      setDiscarded(null);
    },
    newestDraft: () => newest.current,
    store,
  };
}

export type PriceDraft = ReturnType<typeof usePriceDraft>;
